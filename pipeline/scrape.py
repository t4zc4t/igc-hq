"""Turn rendered Liquipedia pages into plain data: tables, points tables, brackets, team cards."""
import re

from bs4 import BeautifulSoup

HEADS = ["h2", "h3", "h4"]


def text(el):
    return re.sub(r"\s+", " ", el.get_text(" ", strip=True)).strip() if el else ""


def team_of(el):
    """Team name inside a cell, if there is one."""
    if el is None:
        return ""
    full = el.select_one(".team-name")
    if full:
        return text(full)
    for sel in (".team-template-text a", ".block-team .name a", ".block-team .name", ".name a"):
        hit = el.select_one(sel)
        if hit:
            return hit.get("title", "").replace(" (page does not exist)", "") or text(hit)
    return ""


def short_of(el):
    hit = el.select_one(".team-shortname, .team-template-team-short, .team-template-team2-short") if el else None
    return text(hit)


def pos(el):
    return (el.sourceline or 0) * 100000 + (el.sourcepos or 0)


def heading(el, heads=HEADS):
    h = el.find_previous(heads)
    return text(h).replace("[edit]", "").strip() if h else ""


def inside_popup(el):
    return el.find_parent(class_=re.compile(r"brkts-popup|navbox")) is not None


def tables(soup):
    """Every modern table widget: prize pools, group standings, rosters, results."""
    out = []
    for tb in soup.find_all("table", class_="table2__table"):
        if inside_popup(tb):
            continue
        heads = []
        head_row = tb.find("tr")
        for th in (head_row.find_all("th") if head_row else []):
            span = int(th.get("colspan", 1) or 1)
            heads += [""] * (span - 1) + [text(th)]
        rows, last = [], []
        for tr in tb.find_all("tr"):
            cells = tr.find_all("td")
            if not cells:
                continue
            row = []
            for td in cells:
                team = team_of(td)
                cell = {"v": text(td)}
                if team:
                    cell["team"] = team
                    s = short_of(td)
                    if s:
                        cell["short"] = s
                link = td.find("a", href=re.compile(r"^/[a-z0-9]+/"))
                if link and not team and link.get("title"):
                    cell["page"] = link["title"]
                row.append(cell)
            # places in a prize pool span several rows, carry them down
            if heads and len(row) < len(heads) and last:
                row = last[:len(heads) - len(row)] + row
            last = row
            rows.append(row)
        if rows:
            kind = "prize" if "prizepooltable" in tb.get("class", []) else "table"
            out.append({"kind": kind, "title": heading(tb), "heads": heads, "rows": rows, "pos": pos(tb)})
    return out


def br_tables(soup):
    """Battle royale points tables: rank, team, total and each game's placement and kills."""
    out = []
    for pt in soup.find_all(class_="panel-table"):
        rows = pt.find_all(class_="panel-table__row", recursive=True)
        head = rows[0] if rows else None
        games = []
        if head:
            nav = head.find(class_=re.compile("cell--game-container"))
            for g in (nav.find_all(class_=re.compile(r"panel-table__cell__game-head")) if nav else []):
                games.append(text(g.find(class_=re.compile("game-title"))) or text(g)[:12])
        teams = []
        for r in rows[1:]:
            rank = r.find(class_="cell--rank")
            team = r.find(class_="cell--team")
            pts = r.find(class_="cell--total-points")
            if not team:
                continue
            per = []
            for g in r.find_all(class_="cell--game"):
                p = text(g.find(class_=re.compile("game-placement")))
                k = text(g.find(class_=re.compile("game-kills")))
                per.append([p, k])
            teams.append({"rank": text(rank), "team": team_of(team) or text(team), "short": short_of(team),
                          "pts": text(pts), "games": per})
        if teams:
            out.append({"kind": "br", "title": heading(pt, ["h2", "h3"]), "games": games, "rows": teams, "pos": pos(pt)})
    return out


def tree_path(match, box):
    """Where a bracket game sits: the branch taken at each round from the final down ("0.1.0").
    The final is "0"; the games feeding it are "0.0" and "0.1", and so on. Match lists have no tree."""
    steps = []
    el = match
    while el is not None and el is not box:
        if "brkts-round-body" in (el.get("class") or []):
            sibs = [x for x in el.parent.find_all(recursive=False) if "brkts-round-body" in (x.get("class") or [])]
            steps.append(str(sibs.index(el)) if el in sibs else "0")
        el = el.parent
    return ".".join(reversed(steps))


def popup_maps(match):
    """Per-map rows from a match's popup: map, mode, both scores, who won and how long, where the page has them."""
    pop = match.find(class_=re.compile(r"\bbrkts-popup\b"))
    if not pop:
        return [], 0
    ts = pop.find(attrs={"data-timestamp": True})
    when = int(ts["data-timestamp"]) if ts and str(ts["data-timestamp"]).isdigit() else 0
    out = []
    for row in pop.find_all(class_=re.compile(r"^brkts-popup-body-(game|grid-row)$")):
        if row.find_parent(class_=re.compile(r"^brkts-popup-body-(game|grid-row)$")):
            continue
        bits = [t for t in (x.strip() for x in row.stripped_strings) if t]
        if not bits:
            continue
        nums = [i for i, t in enumerate(bits) if re.fullmatch(r"\d{1,3}", t)]
        a = bits[nums[0]] if nums else ""
        b = bits[nums[-1]] if len(nums) > 1 else ""
        length = next((t for t in bits if re.fullmatch(r"\d{1,2}:\d\d(:\d\d)?", t)), "")
        name = ""
        for link in row.find_all("a"):
            t = text(link)
            if t and not re.fullmatch(r"[\d:]+", t) and not link.find_parent(class_=re.compile(r"team|opponent|hero|champion|character")):
                name = t
                break
        if not name:
            name = next((t for t in bits if not re.fullmatch(r"[\d:]+", t) and t.lower() not in ("vs", "-")), "")
        icon = row.find(class_=re.compile(r"league-icon|mode"))
        mode = ""
        if icon:
            tag = icon.find(attrs={"title": True})
            mode = (tag or icon).get("title", "") if (tag or icon) else ""
        # a check mark on one side marks the winner when there are no scores (heroes, drafts)
        won = -1
        if a.isdigit() and b.isdigit() and a != b:
            won = int(int(b) > int(a))
        else:
            kids = row.find_all(recursive=False)
            for i, k in enumerate(kids):
                if k.find(class_=re.compile(r"fa-check|check|winner")) or "winner" in " ".join(k.get("class", [])):
                    won = int(i >= len(kids) / 2)
                    break
        if won < 0 and not (a or b):
            continue  # a map that was never played
        out.append({"m": name.replace(" (page does not exist)", ""), "x": mode.replace(" (page does not exist)", ""), "a": a, "b": b, "w": won, "t": length})
    return out, when


def brackets(soup):
    """Bracket and match list games: two sides, scores, who won."""
    out = []
    for box in soup.find_all(class_=re.compile(r"^brkts-(bracket|matchlist)$")):
        if box.find_parent(class_=re.compile(r"^brkts-(bracket|matchlist)$")):
            continue
        rounds = [text(h).split(" ")[0] for h in box.find_all(class_="brkts-round-header")]
        # column names, short form ("UB Quarterfinals") where the page gives one
        heads = []
        head_row = box.find(class_="brkts-round-header")
        if head_row:
            for col in head_row.find_all(recursive=False):
                forms = [text(x) for x in col.find_all(recursive=False)] or [text(col)]
                forms = [f for f in forms if f]
                if forms:
                    heads.append(forms[1] if len(forms) > 1 else forms[0])
        games, paths, maps, times = [], [], [], []
        for m in box.find_all(class_=re.compile(r"^brkts-(match|matchlist-match)$")):
            sides = m.find_all(class_=re.compile(r"brkts-opponent-entry|brkts-matchlist-opponent"), recursive=False) \
                or m.find_all(class_=re.compile(r"brkts-opponent-entry|brkts-matchlist-opponent"))
            sides = [s for s in sides if "brkts-opponent-entry-left" not in s.get("class", [])][:2]
            if len(sides) < 2:
                continue
            pair = []
            for s in sides:
                score = s.find(class_=re.compile(r"brkts-opponent-score-inner|brkts-matchlist-score"))
                pair.append({"team": s.get("aria-label") or team_of(s) or "TBD", "short": short_of(s),
                             "score": text(score),
                             "won": bool(re.search(r"font-weight:\s*bold", str(score.get("style", "")) if score else ""))
                             or "brkts-matchlist-slot-winner" in " ".join(s.get("class", []))})
            if pair[0]["team"] == "TBD" and pair[1]["team"] == "TBD":
                continue
            # winner by score when the page doesn't mark it
            if not any(p["won"] for p in pair):
                a, b = pair[0]["score"], pair[1]["score"]
                if a.isdigit() and b.isdigit() and a != b:
                    pair[int(b) > int(a)]["won"] = True
            games.append(pair)
            paths.append(tree_path(m, box))
            rows, when = popup_maps(m)
            maps.append(rows)
            times.append(when)
        if games:
            part = {"kind": "bracket", "title": heading(box), "rounds": rounds, "games": games, "pos": pos(box)}
            if any(paths):
                part["paths"], part["heads"] = paths, heads
            if any(maps):
                part["maps"] = maps
            if any(times):
                part["times"] = times
            out.append(part)
    return out


def team_cards(soup):
    out = []
    for card in soup.find_all(class_="team-participant-card"):
        full = card.find(class_=re.compile("opponent-full")) or card
        name = team_of(full) or text(full.find(class_=re.compile("opponent")))
        label = text(card.find(class_=re.compile("participant-card__label")))
        roster = [text(m) for m in card.find_all(class_=re.compile("member-name"))]
        if name:
            out.append({"team": name, "short": short_of(card), "label": label, "roster": roster})
    return out


def page(html):
    soup = BeautifulSoup(html, "html.parser")
    parts = sorted(tables(soup) + br_tables(soup) + brackets(soup), key=lambda p: p["pos"])
    for p in parts:
        del p["pos"]
    return {"sections": parts, "teams": team_cards(soup)}
