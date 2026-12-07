"""Write the site's html pages from one shell, so the header, rail and footer stay in sync."""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
BASE = "https://igc-hq.pages.dev"
NAME = "IGC HQ"
DESC = "Indian esports hub: live matches, tournament standings, teams, players and transfers across BGMI, Valorant, CODM and more."

NAV = [("/matches", "Matches"), ("/schedule", "Schedule"), ("/tournaments", "Tournaments"), ("/orgs", "Teams"),
       ("/players", "Players"), ("/transfers", "Transfers"), ("/stats", "Stats"), ("/compare", "Compare")]

SHELL = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="#0F1012">
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/style.css">
<script src="/assets/theme.js"></script>
<link rel="canonical" href="{url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{name}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<script type="application/ld+json">{ld}</script>
</head>
<body data-page="{page}">
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="top-in">
    <a class="brand" href="/"><img src="/assets/icon.svg" alt="" width="28" height="28"><span>IGC<b>HQ</b></span></a>
    <nav aria-label="Main">
{nav}
    </nav>
  </div>
</header>
<div class="ticker" data-ticker aria-label="Live and next matches"></div>
<div class="layout">
  <aside class="rail" data-rail aria-label="Matches"></aside>
  <main id="main" tabindex="-1">
{body}
  </main>
</div>
<footer>
  <div class="foot-in">
    <span>Independent, non-commercial fan project. Not linked to any team, publisher or Liquipedia.</span>
    <span>Data and logos via <a href="https://liquipedia.net" rel="noopener" target="_blank">Liquipedia</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/" rel="noopener" target="_blank">CC BY-SA 3.0</a></span>
  </div>
</footer>
<script type="module" src="/assets/app.js"></script>
</body>
</html>
"""


def head(title, sub="", extra=""):
    return ('    <div class="page-head"><div><h1>{}</h1>{}</div>{}</div>\n'
            .format(title, '<p class="sub">{}</p>'.format(sub) if sub else "", extra))


def box(title, inner, link="", cls=""):
    more = '<a class="more" href="{}">{}</a>'.format(*link) if link else ""
    return ('    <section class="box{}">\n      <div class="box-head"><h2>{}</h2>{}</div>\n{}    </section>\n'
            .format(" " + cls if cls else "", title, more, inner))


GAMES = '      <div class="chips" data-games role="group" aria-label="Game"></div>\n'

PAGES = {
    "index": ("Indian esports hub",
              '    <div data-feature></div>\n'
              + '    <div class="grid-2">\n'
              + box("Tournaments now", '      <div class="list" data-list="t-now"></div>\n', ("/tournaments", "All"))
              + box("Latest transfers", '      <div class="list" data-list="moves"></div>\n', ("/transfers", "All"))
              + '    </div>\n'
              + box("Recent results", '      <div class="list cards" data-list="results"></div>\n', ("/matches?v=done", "All"))
              + box("Top Indian orgs", '      <div class="org-grid" data-list="orgs"></div>\n', ("/orgs", "All teams"))),
    "matches": ("Matches", head("Matches", "Every match of an Indian team, all tiers")
                + '    <div class="bar">\n' + GAMES
                + '      <div class="seg" data-seg="v"><button data-v="next" class="on">Upcoming</button><button data-v="done">Results</button></div>\n    </div>\n'
                + '    <div class="list cards" data-list="matches"></div>\n'),
    "schedule": ("Schedule", head("Schedule", "Day by day, in IST")
                 + '    <div class="bar">\n' + GAMES + '    </div>\n'
                 + '    <div class="days" data-list="days"></div>\n'),
    "tournaments": ("Tournaments", head("Tournaments", "Standings, brackets and prize pools, kept on our site")
                    + '    <div class="bar">\n' + GAMES
                    + '      <div class="seg" data-seg="s"><button data-s="ongoing" class="on">Ongoing</button><button data-s="upcoming">Upcoming</button><button data-s="completed">Recent</button></div>\n    </div>\n'
                    + '    <div class="t-grid" data-list="tournaments"></div>\n'
                    + box("More events", '      <div class="list" data-list="events"></div>\n', cls="quiet")),
    "tournament": ("Tournament", '    <div data-t-head></div>\n    <div class="tabs" data-tabs></div>\n    <div data-t-body></div>\n'),
    "orgs": ("Teams", head("Teams", "Indian orgs across every title")
             + '    <div class="bar">\n' + GAMES
             + '      <input class="search" type="search" placeholder="Search team or tag" aria-label="Search teams" data-search>\n    </div>\n'
             + '    <div class="org-grid" data-list="orgs-all"></div>\n'
             + '    <label class="check"><input type="checkbox" data-gone> Show disbanded</label>\n'),
    "org": ("Team", '    <div data-o-head></div>\n    <div class="tabs" data-tabs></div>\n    <div data-o-body></div>\n'),
    "players": ("Players", head("Players", "Indian rosters and player moves")
                + '    <div class="bar">\n' + GAMES
                + '      <input class="search" type="search" placeholder="Search player" aria-label="Search players" data-search>\n    </div>\n'
                + '    <div class="p-grid" data-list="players"></div>\n'),
    "player": ("Player", '    <div data-p-head></div>\n    <div data-p-body></div>\n'),
    "transfers": ("Transfers", head("Transfers", "Last two months, Indian orgs and players")
                  + '    <div class="bar">\n' + GAMES + '    </div>\n'
                  + '    <div class="list" data-list="transfers"></div>\n'),
    "stats": ("Stats", head("Stats", "The numbers behind the scene")
              + '    <div class="bar">\n' + GAMES + '    </div>\n'
              + '    <div class="grid-2" data-charts></div>\n'),
    "compare": ("Compare", head("Compare", "Two orgs side by side")
                + '    <div class="pick" data-pick></div>\n    <div data-compare></div>\n'),
    "404": ("Not found", head("Out of the zone", "This page isn't on the map.")
            + '    <a class="btn" href="/">Back home</a>\n'),
}


def build():
    for page, (title, body) in PAGES.items():
        path = "/" if page == "index" else "/" + page
        full = NAME + " · Indian esports hub" if page == "index" else title + " · " + NAME
        nav = "\n".join('      <a href="{}"{}>{}</a>'.format(
            h, ' aria-current="page"' if h == path or (h == "/orgs" and page == "org") or
            (h == "/tournaments" and page == "tournament") or (h == "/players" and page == "player") else "", label)
            for h, label in NAV)
        ld = json.dumps({"@context": "https://schema.org", "@type": "WebSite", "name": NAME,
                         "url": BASE + "/", "description": DESC}, ensure_ascii=False)
        html = SHELL.format(title=full, desc=DESC, url=BASE + ("/" if page == "index" else path),
                            name=NAME, ld=ld, page=page, nav=nav, body=body.rstrip("\n"))
        with open(os.path.join(SITE, page + ".html"), "w", encoding="utf-8", newline="\n") as f:
            f.write(html)
    for old in ("events",):
        p = os.path.join(SITE, old + ".html")
        if os.path.exists(p):
            os.remove(p)
    with open(os.path.join(SITE, "_redirects"), "w", encoding="utf-8", newline="\n") as f:
        f.write("/events /tournaments 301\n")
    with open(os.path.join(SITE, "sitemap.xml"), "w", encoding="utf-8", newline="\n") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        for page in PAGES:
            if page in ("404", "org", "tournament", "player"):
                continue
            f.write("  <url><loc>{}{}</loc></url>\n".format(BASE, "/" if page == "index" else "/" + page))
        f.write("</urlset>\n")


if __name__ == "__main__":
    build()
