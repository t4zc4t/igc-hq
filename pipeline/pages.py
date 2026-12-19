"""Write the site's html: the app pages, plus one real page per team and per event so search engines can read them."""
import html
import json
import os
import re
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
DATA = os.path.join(SITE, "data")
BASE = "https://igc-hq.pages.dev"
NAME = "IGC HQ"
DESC = "Indian esports in one place: live matches, tournament standings, teams, players and transfers across BGMI, Valorant, CODM and more."

NAV = [("/matches", "Matches"), ("/tournaments", "Tournaments"), ("/orgs", "Teams"), ("/players", "Players"),
       ("/transfers", "Transfers"), ("/rankings", "Rankings"), ("/stats", "Stats"), ("/compare", "Compare")]

def _ver():
    """Short stamp of the css and js, so a new page never pairs with an old cached stylesheet."""
    import hashlib
    assets = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "assets")
    # app.js pulls charts.js itself, so its import carries the chart file's own stamp
    with open(os.path.join(assets, "charts.js"), "rb") as fh:
        cv = hashlib.sha1(fh.read()).hexdigest()[:8]
    app = os.path.join(assets, "app.js")
    with open(app, encoding="utf-8") as fh:
        src = fh.read()
    new = re.sub(r"from './charts\.js[^']*'", "from './charts.js?v=%s'" % cv, src)
    if new != src:
        with open(app, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(new)
    h = hashlib.sha1()
    for f in ("style.css", "app.js", "charts.js"):
        with open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "assets", f), "rb") as fh:
            h.update(fh.read())
    return h.hexdigest()[:8]


VER = _ver()

SHELL = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="#0B0909">
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Shippori+Mincho+B1:wght@700;800&family=Zen+Kaku+Gothic+New:wght@400;500;700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/style.css?v={ver}">
<script src="/assets/theme.js"></script>
<link rel="modulepreload" href="/assets/app.js?v={ver}">
<link rel="preload" href="/data/titles.json" as="fetch" crossorigin>
<link rel="preload" href="/data/org-index.json" as="fetch" crossorigin>{preload}
<link rel="canonical" href="{url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{name}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">{image}
<script type="application/ld+json">{ld}</script>
</head>
<body class="loading" data-page="{page}"{attrs}>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="top-in">
    <a class="brand" href="/"><img src="/assets/icon.svg" alt="" width="30" height="30"><span>IGC HQ</span></a>
    <nav aria-label="Main">
{nav}
    </nav>
    <div class="tp" data-tp><button type="button" class="tp-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Title"><span class="tp-dot all"></span><span class="tp-n">All titles</span><svg class="tp-ch" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button><div class="tp-menu" role="listbox" aria-label="Title" hidden></div></div>
  </div>
  <div class="loadbar" aria-hidden="true" hidden></div>
</header>
<main id="main" tabindex="-1">
{body}
<div class="loadmark" aria-hidden="true" hidden></div>
</main>
<footer>
  <div class="foot-in">
    <div class="foot-brand">
      <a class="brand" href="/"><img src="/assets/icon.svg" alt="" width="34" height="34"><span>IGC HQ</span></a>
      <p>Indian esports in one place: matches, events, teams and official rankings.</p>
    </div>
    <nav class="foot-nav" aria-label="More">
      <div><h4>Follow</h4><a href="/matches">Matches</a><a href="/tournaments">Tournaments</a><a href="/transfers">Transfers</a></div>
      <div><h4>Teams</h4><a href="/orgs">Teams</a><a href="/players">Players</a><a href="/rankings">Rankings</a></div>
      <div><h4>Numbers</h4><a href="/stats">Stats</a><a href="/compare">Compare</a></div>
    </nav>
  </div>
  <div class="foot-base">
    <p>An independent fan project, not linked to any team or publisher.</p>
    <p>Liquipedia data and logos under <a href="https://creativecommons.org/licenses/by-sa/3.0/" rel="noopener" target="_blank">CC BY-SA 3.0</a></p>
  </div>
</footer>
<script type="module" src="/assets/app.js?v={ver}"></script>
</body>
</html>
"""

e = html.escape


def head(title, sub=""):
    return '  <div class="wrap page-head"><h1>{}</h1>{}</div>\n'.format(title, '<p>{}</p>'.format(sub) if sub else "")


GAMES = ''  # the header picker is the one title filter


def wrap(inner):
    return '  <div class="wrap stack">\n' + inner + '  </div>\n'


PAGES = {
    "index": ("Indian esports in one place",
              '  <section class="hh"><div class="wrap hh-in"><div class="spot" data-spot></div><div class="hh-tiles" data-tiles></div></div></section>\n'
              + wrap('    <div class="two-col level">\n      <section class="chart"><h2>Live and next</h2><div class="board" data-board aria-label="Live and next matches"></div></section>\n'
                     '      <section class="chart tabbed" data-hrank></section>\n    </div>\n'
                     '    <div class="two-col level">\n      <section class="chart" data-feature></section>\n'
                     '      <section class="chart"><h2>Transfers</h2><div class="moves fill" data-list="moves"></div></section>\n    </div>\n'
                     '    <div class="two-col level">\n      <section class="chart"><h2>Events</h2><div class="events fill" data-list="t-now"></div></section>\n'
                     '      <section class="chart"><h2>Teams</h2><div class="crests half" data-list="orgs"></div></section>\n    </div>\n')),
    "matches": ("Matches", head("Matches", "Times in IST")
                + wrap('    <section data-next><h2 class="h2">Coming up</h2><div class="board tall" data-list="matches"></div></section>\n'
                       + '    <section><h2 class="h2">Results</h2><div class="board tall" data-list="results"></div></section>\n')),
    "tournaments": ("Tournaments", head("Tournaments")
                    + wrap('    <section data-run><h2 class="h2">Running</h2><div class="events big" data-list="tournaments"></div></section>\n'
                           + '    <div class="two-col level" data-pair>\n'
                           + '      <section class="chart"><h2>Coming up</h2><div class="events inside" data-list="t-up"></div></section>\n'
                           + '      <section class="chart"><h2>Finished</h2><div class="events inside" data-list="t-done"></div></section>\n    </div>\n'
                           + '    <section><h2 class="h2">More events</h2><div class="events quiet" data-list="events"></div></section>\n')),
    "tournament": ("Tournament", '  <div data-t-head></div>\n' + wrap('    <div class="tabs" data-tabs></div>\n    <div data-t-body></div>\n')),
    "orgs": ("Teams", head("Teams")
             + wrap('    <div class="two-col level" data-ocards></div>\n'
                    + '    <section><div class="sec-head"><h2 class="h2">All teams</h2>\n'
                    + '      <input class="search" type="search" placeholder="Search a team or tag" aria-label="Search teams" data-search>\n'
                    + '      <label class="check"><input type="checkbox" data-gone> Disbanded too</label></div>\n'
                    + '    <div class="crests big" data-list="orgs-all"></div></section>\n')),
    "org": ("Team", '  <div data-o-head></div>\n' + wrap('    <div class="tabs" data-tabs></div>\n    <div data-o-body></div>\n')),
    "players": ("Players", head("Players")
                + wrap('    <div class="podium five" data-ranked></div>\n'
                       + '    <div class="two-col level" data-pcards></div>\n'
                       + '    <section><div class="sec-head"><h2 class="h2">All players</h2>\n'
                       + '      <input class="search" type="search" placeholder="Search a player" aria-label="Search players" data-search></div>\n'
                       + '    <div class="roll" data-list="players"></div></section>\n')),
    "player": ("Player", '  <div data-p-head></div>\n' + wrap('    <div data-p-body></div>\n')),
    "match": ("Match", '  <div data-m-head></div>\n' + wrap('    <div data-m-body></div>\n')),
    "transfers": ("Transfers", head("Transfers", "Last two months")
                  + wrap('    <div class="moves" data-list="transfers"></div>\n')),
    "stats": ("Stats", head("Stats")
              + wrap('    <div class="bar filters">\n' + GAMES
                     + '      <div class="seg" data-seg="p"><button data-p="3">3 months</button><button data-p="6">6 months</button><button data-p="12" class="on">12 months</button><button data-p="24">2 years</button></div>\n'
                     + '      <div class="seg" data-seg="tier" aria-label="Tier"><button data-tier="5" class="on">All tiers</button><button data-tier="1">S-tier</button><button data-tier="2">A and up</button><button data-tier="3">B and up</button><button data-tier="4">C and up</button></div>\n'
                     + '      <div class="seg" data-seg="min" aria-label="Minimum matches"><span class="seg-l">Min. matches</span><button data-min="3">3</button><button data-min="5" class="on">5</button><button data-min="10">10</button><button data-min="20">20</button></div>\n' + '      <label class="check"><input type="checkbox" data-gone> Include disbanded orgs</label>\n' + '    </div>\n'
                     + '    <div class="charts" data-charts></div>\n')),
    "compare": ("Compare", head("Compare", "Up to three teams")
                + wrap('    <div class="bar filters">\n      <div class="pick" data-pick></div>\n' + '      <label class="check"><input type="checkbox" data-gone> Include disbanded orgs</label>\n' + '    </div>\n'
                       + '    <div class="bar filters">\n' + GAMES
                       + '      <div class="seg" data-seg="p"><button data-p="3">3 months</button><button data-p="6">6 months</button><button data-p="12" class="on">12 months</button><button data-p="24">2 years</button></div>\n'
                       + '      <div class="seg" data-seg="tier" aria-label="Tier"><button data-tier="5" class="on">All tiers</button><button data-tier="1">S-tier</button><button data-tier="2">A and up</button><button data-tier="3">B and up</button><button data-tier="4">C and up</button></div>\n    </div>\n'
                       + '    <div data-compare></div>\n')),
    "rankings": ("Rankings", head("Rankings", "Official rankings only")
                 + wrap('    <div data-rank></div>\n')),
    "bot": ("Crawler", head("IGCHQ crawler")
            + wrap('    <p>IGC HQ reads public Liquipedia and VLR.gg pages for Indian esports coverage: match lists through the day, plus a nightly read of results, events, teams and players. Requests are spaced out and follow each site\'s rules.</p>\n')),
    "404": ("Not found", head("Page not found")
            + wrap('    <a class="btn" href="/">Home</a>\n')),
}


def nav_for(path):
    return "\n".join('      <a href="{}"{}>{}</a>'.format(h, ' aria-current="page"' if path.startswith(h) else "", label)
                     for h, label in NAV)


def write(path, page, title, body, url, desc=DESC, ld=None, attrs="", image=""):
    ld = ld or {"@context": "https://schema.org", "@type": "WebSite", "name": NAME, "url": BASE + "/", "description": DESC}
    need = {"stats": ["stats.json", "ratings.json"], "rankings": ["rankings.json"], "compare": ["stats.json", "matches.json", "ratings.json"], "tournaments": ["tournaments.json", "events.json"], "index": ["matches-recent.json", "rankings.json"],
            "transfers": ["transfers.json"], "players": ["players.json", "rankings.json"]}.get(page, [])
    preload = "".join('\n<link rel="preload" href="/data/{}" as="fetch" crossorigin>'.format(f) for f in need)
    out = SHELL.format(title=e(title), desc=e(desc), url=url, name=NAME, page=page, attrs=attrs, preload=preload, ver=VER,
                       nav=nav_for(url.replace(BASE, "")), body=body.rstrip("\n"),
                       ld=json.dumps(ld, ensure_ascii=False).replace("</", "<\\/"),
                       image='\n<meta property="og:image" content="{}">'.format(BASE + image) if image else "")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(out)


def load(name, default):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def fid(game, page):
    import re
    return game + "--" + re.sub(r"[^a-z0-9]+", "-", page.lower()).strip("-")


LINKS = {"website": lambda v: v if v.startswith("http") else "https://" + v, "twitter": lambda v: "https://x.com/" + v,
         "instagram": lambda v: "https://instagram.com/" + v, "youtube": lambda v: v if v.startswith("http") else "https://youtube.com/" + v}


def slab(o, titles):
    """The team header as the script draws it, so the page doesn't jump when the script takes over."""
    if o.get("logo"):
        dark = '<img class="l-dark" src="{}" alt="">'.format(e(o["logo_dark"])) if o.get("logo_dark") else ""
        cls = "logo has xl" + (" two" if o.get("logo_dark") else "") + (" plate" if o.get("logo_plate") else "") + (" dim" if o.get("logo_dim") else "")
        mark = '<span class="{}"><img class="l-light" src="{}" alt="">{}</span>'.format(cls, e(o["logo"]), dark)
    else:
        mark = '<span class="logo xl">{}</span>'.format(e(o.get("short") or o["name"][:2].upper()))
    tags = "".join('<span class="game">{}</span>'.format(e(titles.get(g, g))) for g in o["games"])
    nums = '<div class="num"><b class="sk"></b><span>&nbsp;</span></div>' * 4
    colour = ' data-c="{}"'.format(e(o["color"])) if o.get("color") else ""
    return ('<section class="slab"{}><div class="slab-in">{}<div class="min0"><h1>{}</h1><div class="facts">{}</div></div>'
            '<div class="numbers">{}</div></div></section>').format(colour, mark, e(o["name"]), tags, nums)


def team_pages(titles):
    """A static page per org: name, squads, rosters and recent finishes, ready before any script runs."""
    out = []
    for o in load("orgs.json", []):
        games = ", ".join(titles.get(g, g) for g in o["games"])
        squads, same = [], []
        for t in o["teams"]:
            doc = load(os.path.join("teams", fid(t["game"], t["page"]) + ".json"), {}) if t.get("page") else {}
            people = [p.get("id") for p in doc.get("roster", [])] or [p["name"] for p in t.get("roster", [])]
            squads.append("<li><h3>{} · {}</h3><p>{}</p></li>".format(
                e(titles.get(t["game"], t["game"])), e(t["name"]), e(", ".join(people)) or "Roster not listed"))
            for r in doc.get("results", [])[:4]:
                squads.append("<li>{} {} at {}</li>".format(e(r["date"]), e(r["place"]), e(r["event"])))
            same += [f(v) for k, v in (t.get("links") or {}).items() if k in LINKS for f in [LINKS[k]]]
        desc = "{} is an Indian esports org playing {}. Rosters, matches, results and transfers.".format(o["name"], games)
        body = ('  <div data-o-head>{}</div>\n'.format(slab(o, titles))
                + wrap('    <div class="tabs" data-tabs></div>\n    <div data-o-body><div class="page-head" data-pre><p>{}</p><ul>{}</ul></div></div>\n'
                       .format(e(desc), "".join(squads))))
        ld = {"@context": "https://schema.org", "@type": "SportsOrganization", "name": o["name"], "sport": "Esports",
              "url": BASE + "/team/" + o["slug"] + "/", "location": "India", "sameAs": sorted(set(same))}
        if o.get("logo"):
            ld["logo"] = BASE + o["logo"]
        url = BASE + "/team/" + o["slug"] + "/"
        write(os.path.join(SITE, "team", o["slug"], "index.html"), "org", o["name"] + " · " + NAME, body, url, desc, ld,
              ' data-slug="{}"'.format(e(o["slug"])), o.get("logo", ""))
        out.append(url)
    return out


def event_pages(titles):
    out = []
    for t in load("tournaments.json", []):
        doc = load(os.path.join("t", t["id"] + ".json"), {})
        name = t.get("full") or t["name"]
        desc = "{} ({}): standings, brackets, teams and prize pool{}.".format(
            name, titles.get(t["game"], t["game"]), ", " + t["start"] + " to " + t["end"] if t.get("start") and t.get("end") else "")
        rows = []
        for s in doc.get("sections", [])[:3]:
            if s["kind"] == "br":
                rows.append("<h2>{}</h2><ol>{}</ol>".format(e(s["title"]), "".join("<li>{} {} pts</li>".format(e(r["team"]), e(r["pts"])) for r in s["rows"])))
            elif s["kind"] in ("table", "prize"):
                rows.append("<h2>{}</h2><ol>{}</ol>".format(e(s["title"]), "".join(
                    "<li>{}</li>".format(e(" ".join(c["v"] for c in r))) for r in s["rows"][:16])))
        body = '  <div class="wrap page-head" data-pre><h1>{}</h1><p>{}</p>{}</div>\n'.format(e(name), e(desc), "".join(rows)) + PAGES["tournament"][1]
        ld = {"@context": "https://schema.org", "@type": "SportsEvent", "name": name, "sport": "Esports",
              "url": BASE + "/event/" + t["id"] + "/", "startDate": t.get("start") or None, "endDate": t.get("end") or None,
              "location": {"@type": "Place", "name": t.get("location") or "Online"}}
        url = BASE + "/event/" + t["id"] + "/"
        write(os.path.join(SITE, "event", t["id"], "index.html"), "tournament", name + " · " + NAME, body, url, desc, ld,
              ' data-id="{}"'.format(e(t["id"])))
        out.append(url)
    return out


def vlr_events():
    """A short list of the VLR events we export, so an event page can find its own leaderboard."""
    import glob
    rows = []
    for f in sorted(glob.glob(os.path.join(DATA, "vlr", "event-*.json"))):
        d = load(os.path.relpath(f, DATA), {})
        if d.get("id") and d.get("name"):
            rows.append({"id": d["id"], "name": d["name"]})
    if rows:
        with open(os.path.join(DATA, "vlr", "events.json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))


def pfile(game, pid):
    """A player's file name: title and id, lower case, safe characters only (the page builds the same)."""
    return game + "~" + re.sub(r"[^a-z0-9]+", "-", pid.lower()).strip("-") + ".json"


def slices():
    """Small files per page, so a page reads what it shows and not the whole data set."""
    import time
    orgs = load("orgs.json", [])
    if orgs:
        lite = [{**o, "teams": [{k: t[k] for k in ("game", "name", "page", "doc", "disbanded", "created") if k in t} for t in o["teams"]]} for o in orgs]
        with open(os.path.join(DATA, "org-index.json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(lite, f, ensure_ascii=False, separators=(",", ":"))
        moves, placed = load("transfers.json", []), load("results.json", [])
        prize = (load("stats.json", {}) or {}).get("prize", {})
        shutil.rmtree(os.path.join(DATA, "org"), ignore_errors=True)
        os.makedirs(os.path.join(DATA, "org"))
        for o in orgs:
            s = o["slug"]
            doc = {"org": o, "moves": [m for m in moves if s in (m.get("from_org"), m.get("to_org"))],
                   "results": [r for r in placed if r.get("org") == s], "prize": prize.get(s, {})}
            with open(os.path.join(DATA, "org", s + ".json"), "w", encoding="utf-8", newline="\n") as f:
                json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    # one small file per player with their own results, so a player page doesn't load every career
    careers = load("careers.json", {})
    if careers:
        shutil.rmtree(os.path.join(DATA, "player"), ignore_errors=True)
        os.makedirs(os.path.join(DATA, "player"))
        for key, c in careers.items():
            game, _, pid = key.partition("~")
            rows = (c or {}).get("rows") or []
            if not rows:
                continue
            with open(os.path.join(DATA, "player", pfile(game, pid)), "w", encoding="utf-8", newline="\n") as f:
                json.dump({"rows": rows[:80]}, f, ensure_ascii=False, separators=(",", ":"))
    # the live feed covers the last three days and what's ahead; this covers the weeks before
    cut = time.time() - 35 * 86400
    recent = [m for m in load("matches.json", []) if m.get("time", 0) >= cut]
    with open(os.path.join(DATA, "matches-recent.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(recent, f, ensure_ascii=False, separators=(",", ":"))


def build():
    vlr_events()
    slices()
    titles = {t["id"]: t["name"] for t in load("titles.json", [])}
    for page, (title, body) in PAGES.items():
        path = "/" if page == "index" else "/" + page
        full = NAME + " · Indian esports in one place" if page == "index" else title + " · " + NAME
        write(os.path.join(SITE, page + ".html"), page, full, body, BASE + path)
    for old in ("events", "schedule", "international"):
        p = os.path.join(SITE, old + ".html")
        if os.path.exists(p):
            os.remove(p)
    for d in ("team", "event"):
        shutil.rmtree(os.path.join(SITE, d), ignore_errors=True)
    urls = [BASE + ("/" if p == "index" else "/" + p) for p in PAGES if p not in ("404", "bot", "org", "tournament", "player", "match")]
    urls += team_pages(titles) + event_pages(titles)
    with open(os.path.join(SITE, "_redirects"), "w", encoding="utf-8", newline="\n") as f:
        f.write("/events /tournaments 301\n/schedule /matches 301\n/international /rankings 302\n")
        # orgs folded into another org keep working links
        for old, new in sorted(load("moved.json", {}).items()):
            f.write("/team/{}/ /team/{}/ 301\n".format(old, new))
    with open(os.path.join(SITE, "sitemap.xml"), "w", encoding="utf-8", newline="\n") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        for u in urls:
            f.write("  <url><loc>{}</loc></url>\n".format(u))
        f.write("</urlset>\n")


if __name__ == "__main__":
    build()
