# IGC HQ

Indian esports in one place: live matches, tournament standings, teams, players, transfers and stats across every title India plays.

Live at **https://igc-hq.pages.dev**

## Titles

BGMI, Valorant, CODM, Free Fire, Pokémon Unite, CS2, Brawl Stars, Dota 2, Mobile Legends, Rocket League, Apex Legends, EA FC and fighting games. Each one maps to a Liquipedia wiki in `pipeline/titles.py`, so adding a title is one line.

## Where the data comes from

Most of it is read from [Liquipedia](https://liquipedia.net) through its public MediaWiki API, under the [API terms of use](https://liquipedia.net/api-terms-of-use):

- one request every 2 seconds, one page render every 30 seconds
- a named User-Agent and gzip on every call
- no scraping of rendered pages

Two more feeds sit on top for matches:

- [PandaScore](https://pandascore.co)'s free fixtures plan (needs the `PANDASCORE_TOKEN` secret) adds fixtures and live scores for CS2, Valorant, MLBB, Dota 2, Rocket League and EA FC
- [VLR.gg](https://www.vlr.gg) for Valorant, read from its pages since it has no API, one request a second, only paths its robots.txt allows (never `/search`)

Liquipedia content is licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), so the data files in `site/data` carry the same licence and credit Liquipedia.

## How each part is built

**Orgs.** Every wiki has a `Category:Indian Teams` list. Each team page's infobox gives the name, start year, disbanded date and socials. Teams with the same name across wikis are merged into one org (GodLike Esports on BGMI, Valorant, CODM and so on). The name is cut down to its core ("GodLike Esports" → `godlike`) and `pipeline/aliases.json` joins brands that go by different names (Team SouL → S8UL). `pipeline/short.json` holds the tags people use, like TAG for Team Aryan.

**One org, many squads.** Sister squads are folded into their parent: Liquipedia's own team tabs link squads that share the parent's name (Global Esports Academy and Phoenix under Global Esports), and `pipeline/groups.json` holds the rest by hand. Joint brands are listed under every owner without repeating the org: RNTX (Revenant XSpark) belongs to Revenant Esports and XSpark, Orangutan x Elite to Orangutan and Team Elite. Collab names with an "x" never chain two orgs into one. Within an org there's one squad per title and name, the active page with a roster wins.

**Team colours.** Each org's colour is the strongest hue in its logo (Pillow, 12 hue buckets, grey and dark pixels ignored). It tints the org's head, its match rows, table rows and chart bars.

**Rosters.** Liquipedia fills its rosters at render time, so they can't be read from page text. Instead the pipeline reads every transfer row of this year and last year (one call per wiki). A player's latest move decides where they are now, and each team's roster is everyone whose last move went there.

**Teams without a page.** Many Indian BGMI and Free Fire teams (RNTX, Epigrotive Gaming, Quantum Sparks) have no Liquipedia page, so they aren't in the category. A team with no page counts as Indian when its current roster has at least two Indian-flagged players and no flagged player from anywhere else.

**Transfers.** Moves from the last two months where either team is an Indian org or any player carries the Indian flag.

**Matches.** Liquipedia's match ticker module is expanded with a condition listing the org's teams as opponents, every tier from 1 to 5, once for upcoming and once for recent games. This is two renders per head-to-head title. Battle royale titles (BGMI, Free Fire, Apex) don't have head-to-head matches, so they show through events.

**Valorant from VLR.** The Indian teams are every team VLR's Asia-Pacific and Game Changers rankings list under India; the ones with no Liquipedia page become squads of their own (Kryon Esports, SIGN Esports and so on). Each data run reads every one of those teams' match pages for results with map scores, plus VLR's schedule and results pages for fixtures and live games, and where Liquipedia and VLR both have a match the VLR row wins. VLR events starting in the next week with an Indian team in them show on the home board even before their bracket is seeded. List times on VLR are US Central and its timestamps US Eastern, both turned into UTC.

**Ratings.** `pipeline/ratings.py` runs after the stats step and writes `ratings.json` and `intl.json`.
Head-to-head titles use Elo over every match on file (Indian and foreign sides both rated, K from 16 up to 48 as the tier rises).
Battle royale titles use points from finishes: tier weight (S 10, A 5, B 2.5, C 1.2, qualifier 0.6) times a place weight (1st 1, 2nd 0.62, 3rd 0.42, 4th 0.3, top 8 0.18, top 16 0.08), halving every 180 days.
Players get credit for every finish their team had while they were on its roster (current roster from join date, former players from join to leave date).
Valorant players also get a performance rating from VLR match pages (cached in `vlr-maps.json`): 0.45 rating + 0.25 ACS/220 + 0.15 KAST/72 + 0.15 ADR/140, scaled by opponent Elo and pulled toward 1.0 until about ten maps.
An event counts as international by its name (World, Global, EWC, PMGC, FFWS and so on as global; Asia, South Asia, Pacific as regional; Indian organisers and words as domestic).

**One match list.** Every page reads matches through the same loader in `app.js`: GitHub's fresh copy of `matches.json` (the site's own copy as fallback) with VLR's live Valorant merged on top. Pages that show matches redraw by themselves when new scores or fixtures land, checked every 30 seconds while the tab is open.

**Live Valorant.** `functions/api/valo/` is a Cloudflare Pages Function that reads VLR when someone has the site open: `/api/valo/feed` (Indian fixtures, live and recent results, cached 20 seconds) and `/api/valo/match/<id>` (vetoes, each map's score, halves, round by round results and every player's rating, ACS, K/D/A, KAST, ADR, HS%, first kills and deaths; cached 15 seconds while live, 6 hours once final). The board polls the feed every 30 seconds and a live match page every 15.

**Tournament copies.** Every India event (ongoing, starting within three weeks, or finished in the last five days) and every event an Indian team has a match in from ten days back to three weeks ahead gets its own page on the site. `pipeline/deep.py` renders the Liquipedia page and `pipeline/scrape.py` reads it into plain data: battle royale points tables (rank, points, each game's placement and kills), group tables, brackets, prize pools and team cards with rosters. Live events are re-read every run, others once a day, up to 16 renders a run (`TOURNEY_BUDGET`). Copies are dropped two weeks after an event ends.

**Team copies.** Every active Indian team page is rendered in turn, oldest copy first, up to 18 a run (`TEAM_BUDGET`), so each one is refreshed about every two days. A copy holds the active roster, staff, former players, placements with prize money and the last matches.

**Players.** Everyone on an Indian roster plus every Indian-flagged player in the transfer logs, with their moves from the last two years.

**Stats.** Transfer activity per month by title, moves in and out per org over six months, prize money and podiums over twelve months (from the team copies). Win rates, form and head to head are worked out in the browser from the match list.

**Events.** Each wiki's `Liquipedia:Tournaments` list, with country, tier and USD prize pool read from each tournament's infobox. An event counts as Indian when it's hosted in India or has India in its name.

**Pages search engines can read.** `pipeline/pages.py` writes a real page for every org (`/team/<slug>/`) and every tournament we copy (`/event/<id>/`) with the name, squads, rosters, recent finishes or standings already in the html, plus a description and structured data (SportsOrganization, SportsEvent). All of them go in `sitemap.xml`. The update workflow rebuilds them after each data run.

## Running it

```
python pipeline/update.py              # everything, about 30 minutes
python pipeline/update.py --quick      # skip matches (no 30s renders)
python pipeline/update.py bgmi valorant  # only these titles, the rest is kept
python pipeline/pages.py               # rebuild the html pages, team and event pages included
python -m unittest discover -s tests
```

The `Update` workflow runs every 3 hours and commits `site/data` only when something changed. Cloudflare Pages serves the `site` folder as is, with no build step, plus the function in `functions/`.

## Not affiliated

An independent, non-commercial fan project. Not associated with any team, publisher or Liquipedia.
