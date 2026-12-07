"""Write the site's html pages from one shell, so the header and footer stay in sync."""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
BASE = "https://igc-hq.pages.dev"
NAME = "IGC HQ"
DESC = "Indian esports in one place: matches, transfers, events and orgs across BGMI, Valorant, CODM and more."

NAV = [("/matches", "Matches"), ("/transfers", "Transfers"), ("/events", "Events"), ("/orgs", "Orgs")]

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
  <div class="wrap top-row">
    <a class="brand" href="/">
      <img class="brand-icon" src="/assets/icon.svg" alt="" width="30" height="30">
      <span class="brand-name">IGC HQ</span>
      <span class="brand-jp" lang="ja">本部</span>
    </a>
    <nav aria-label="Main">
{nav}
    </nav>
  </div>
</header>

<main id="main" tabindex="-1">
{body}
</main>

<footer>
  <div class="wrap foot-row">
    <span>An independent, non-commercial fan project. Not associated with any team, publisher or Liquipedia.</span>
    <span>Data from <a class="text-link" href="https://liquipedia.net" rel="noopener" target="_blank">Liquipedia</a>, under <a class="text-link" href="https://creativecommons.org/licenses/by-sa/3.0/" rel="noopener" target="_blank">CC BY-SA 3.0</a></span>
  </div>
</footer>
<script type="module" src="/assets/app.js"></script>
</body>
</html>
"""


def head(title, lede, jp=""):
    return ('  <section class="hero small">\n    <div class="wrap">\n'
            '      <p class="eyebrow" lang="ja">{}</p>\n'
            '      <h1 class="hero-title">{}</h1>\n'
            '      <p class="lede">{}</p>\n'
            '    </div>\n  </section>\n').format(jp, title, lede)


def band(num, jp, title, link="", inner="", cls=""):
    more = '<a class="text-link" href="{}">{}</a>'.format(*link) if link else ""
    return ('  <section class="band{cls}">\n    <div class="wrap">\n'
            '      <div class="band-head"><span class="band-no">{num}</span><span class="band-jp" lang="ja">{jp}</span>'
            '<h2>{title}</h2>{more}</div>\n{inner}    </div>\n  </section>\n').format(
                cls=" " + cls if cls else "", num=num, jp=jp, title=title, more=more, inner=inner)


CHIPS = '    <div class="chips" data-games role="group" aria-label="Game"></div>\n'

PAGES = {
    "index": ("Indian esports, every title", """  <section class="hero">
    <div class="wrap hero-grid">
      <div class="hero-text">
        <p class="eyebrow">Indian esports hub</p>
        <h1 class="hero-title">Every Indian team, every title</h1>
        <p class="lede">Matches, transfers, events and orgs from BGMI to Valorant, in one place.</p>
      </div>
      <div class="stats" data-stats></div>
    </div>
  </section>
""" + band("01", "試合", "Next up", ("/matches", "All matches"), '      <div class="list two" data-list="next"></div>\n')
    + band("02", "移籍", "Latest transfers", ("/transfers", "All transfers"), '      <div class="list two" data-list="moves"></div>\n', "alt")
    + band("03", "大会", "Events", ("/events", "All events"), '      <div class="list" data-list="events"></div>\n')
    + band("04", "組織", "Orgs", ("/orgs", "All orgs"), '      <div class="org-grid" data-list="orgs"></div>\n', "alt")),
    "matches": ("Matches", head("Matches", jp="試合", lede="Every match of an Indian team, all tiers.") + """
  <section class="band">
    <div class="wrap">
    <div class="rank-bar">
""" + CHIPS + """      <div class="seg" role="group" aria-label="Show">
        <button class="seg-btn on" type="button" data-when="next">Upcoming</button>
        <button class="seg-btn" type="button" data-when="done">Results</button>
      </div>
    </div>
    <div class="list" data-list="matches"></div>
    </div>
  </section>
"""),
    "transfers": ("Transfers", head("Transfers", jp="移籍", lede="Roster moves involving Indian orgs and players, last two months.") + """
  <section class="band">
    <div class="wrap">
    <div class="rank-bar">
""" + CHIPS + """    </div>
    <div class="list" data-list="transfers"></div>
    </div>
  </section>
"""),
    "events": ("Events", head("Events", jp="大会", lede="Ongoing, upcoming and recent tournaments.") + """
  <section class="band">
    <div class="wrap">
    <div class="rank-bar">
""" + CHIPS + """      <div class="seg" role="group" aria-label="Show">
        <button class="seg-btn on" type="button" data-state="ongoing">Ongoing</button>
        <button class="seg-btn" type="button" data-state="upcoming">Upcoming</button>
        <button class="seg-btn" type="button" data-state="completed">Recent</button>
      </div>
    </div>
    <div class="list" data-list="events-all"></div>
    </div>
  </section>
"""),
    "orgs": ("Orgs", head("Orgs", jp="組織", lede="Every Indian org, across all the titles they play.") + """
  <section class="band">
    <div class="wrap">
    <div class="rank-bar">
""" + CHIPS + """      <input class="search" type="search" placeholder="Find an org" aria-label="Find an org" data-search>
    </div>
    <div class="org-grid" data-list="orgs-all"></div>
    <p class="fine"><label><input type="checkbox" data-gone> Show disbanded</label></p>
    </div>
  </section>
"""),
    "org": ("Org", """  <section class="hero org-hero">
    <div class="wrap org-head">
      <span class="mark big" data-mark></span>
      <div>
        <p class="eyebrow" data-short>Org</p>
        <h1 class="hero-title" data-name>Org</h1>
        <div class="org-games" data-org-games></div>
      </div>
      <div class="stats" data-org-stats></div>
    </div>
  </section>
""" + band("01", "部隊", "Teams", "", '      <div class="facts" data-list="squads"></div>\n')
    + band("02", "試合", "Matches", "", '      <div class="list" data-list="org-matches"></div>\n', "alt")
    + band("03", "移籍", "Transfers", "", '      <div class="list" data-list="org-moves"></div>\n')),
    "404": ("Not found", """  <section class="wrap page-head lost">
    <h1 class="page-title">Out of the zone.</h1>
    <p class="lede">This page isn't on the map. The homepage has everything the site covers so far.</p>
    <div class="cta"><a class="btn btn-solid" href="/">Back to the homepage</a></div>
  </section>
"""),
}


def build():
    for page, (title, body) in PAGES.items():
        path = "/" if page == "index" else "/" + page
        full = NAME + " · Indian esports hub" if page == "index" else title + " · " + NAME
        nav = "\n".join('      <a href="{}"{}>{}</a>'.format(
            h, ' aria-current="page"' if h == path else "", label) for h, label in NAV)
        ld = json.dumps({"@context": "https://schema.org", "@type": "WebSite", "name": NAME,
                         "url": BASE + "/", "description": DESC}, ensure_ascii=False)
        html = SHELL.format(title=full, desc=DESC, url=BASE + ("/" if page == "index" else path),
                            name=NAME, ld=ld, page=page, nav=nav, body=body.rstrip("\n"))
        with open(os.path.join(SITE, page + ".html"), "w", encoding="utf-8", newline="\n") as f:
            f.write(html)
    with open(os.path.join(SITE, "sitemap.xml"), "w", encoding="utf-8", newline="\n") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        for page in PAGES:
            if page in ("404", "org"):
                continue
            f.write("  <url><loc>{}{}</loc></url>\n".format(BASE, "/" if page == "index" else "/" + page))
        f.write("</urlset>\n")


if __name__ == "__main__":
    build()
