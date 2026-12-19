"""Reading templates out of wikitext and cards out of rendered match pages."""
import html
import re


def templates(text, name):
    """Every {{name|...}} in text as a dict of its named params."""
    out = []
    pat = re.compile(r"\{\{\s*" + re.escape(name).replace(r"\ ", r"[ _]") + r"\s*[|}]", re.I)
    for m in pat.finditer(text):
        start, depth, i = m.start(), 0, m.start()
        while i < len(text) - 1:
            two = text[i:i + 2]
            if two == "{{":
                depth += 1
                i += 2
                continue
            if two == "}}":
                depth -= 1
                i += 2
                if depth == 0:
                    break
                continue
            i += 1
        out.append(params(text[start + 2:i - 2]))
    return out


def params(body):
    parts, depth, cur = [], 0, ""
    i = 0
    while i < len(body):
        two = body[i:i + 2]
        if two in ("{{", "[["):
            depth += 1
            cur += two
            i += 2
            continue
        if two in ("}}", "]]"):
            depth -= 1
            cur += two
            i += 2
            continue
        if body[i] == "|" and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += body[i]
        i += 1
    parts.append(cur)
    out = {}
    for p in parts[1:]:
        if "=" in p:
            k, v = p.split("=", 1)
            out[k.strip().lower()] = v.strip()
    return out


def plain(v):
    """Wikitext value to plain text."""
    if not v:
        return ""
    v = re.sub(r"<!--.*?(-->|$)", "", v, flags=re.S)
    v = re.sub(r"<ref.*?(</ref>|/>)", "", v, flags=re.S)
    v = re.sub(r"\{\{[Ff]lag\|[^}]*\}\}", "", v)
    v = re.sub(r"\{\{[^{}]*\}\}", "", v)
    v = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", v)
    v = re.sub(r"\[https?://\S+ ([^\]]*)\]", r"\1", v)
    v = re.sub(r"'''?|<[^>]+>", "", v)
    return html.unescape(v).strip()


def key(name):
    """Lowercase team id the way Liquipedia templates spell them."""
    return re.sub(r"\s+", " ", (name or "").replace("_", " ")).strip().lower()


# ----- rendered Liquipedia:Matches -----

def _text(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s)).strip()


def match_cards(page):
    out, seen = [], set()
    for card in page.split('<div class="match-ticker-card" ')[1:]:
        ts = re.search(r'data-match-timestamp="(\d+)"', card)
        if not ts:
            continue
        head = re.search(r'match-ticker-card&#95;&#95;header">.*?</span></span><div>(.*?)</div>', card, re.S)
        opps = []
        for o in re.split(r'<div class="match-ticker-card&#95;&#95;opponent(?=[ "])', card)[1:3]:
            link = re.search(r'<span class="name[^"]*"[^>]*><a href="[^"]*" (?:class="new" )?title="([^"]+)"', o)
            name = re.search(r'<div class="team-name">(.*?)</div>', o)
            short = re.search(r'<div class="team-shortname">(.*?)</div>', o)
            score = re.search(r'opponent-score">(.*?)</div>', o, re.S)
            title = link.group(1).replace(" (page does not exist)", "") if link else ""
            opps.append({
                "page": title,
                "name": _text(name.group(1)) if name else title or "TBD",
                "short": _text(short.group(1)) if short else "",
                "score": _text(score.group(1)) if score else "",
                "won": o.startswith(" winner") or o.startswith(' winner'),
            })
        tour = re.search(r'match-ticker-card-tournament-name"><a href="([^"]+)" title="[^"]*">(.*?)</a>', card, re.S)
        if "results-ffa" in card or len(opps) != 2:
            # battle royale: one card per map, top three places shown
            places = []
            for row in card.split("results-ffa-positionrow")[1:4]:
                link = re.search(r'<a href="[^"]*" (?:class="new" )?title="([^"]+)"', row)
                name = re.search(r'<div class="team-name">(.*?)</div>', row)
                short = re.search(r'<div class="team-shortname">(.*?)</div>', row)
                title = link.group(1).replace(" (page does not exist)", "") if link else ""
                places.append({"page": title, "name": _text(name.group(1)) if name else title,
                               "short": _text(short.group(1)) if short else ""})
            stage = re.search(r'match-ticker-card-tournament-game">(.*?)</span>', card, re.S)
            m = {
                "time": int(ts.group(1)),
                "done": 'data-finished="finished"' in card,
                "ffa": True,
                "format": _text(head.group(1)) if head else "",
                "stage": _text(stage.group(1)) if stage else "",
                "teams": [],
                "places": places,
                "event": _text(tour.group(2)) if tour else "",
                "event_url": ("https://liquipedia.net" + html.unescape(tour.group(1)).split("#")[0]) if tour else "",
            }
            out.append(m)
            continue
        m = {
            "time": int(ts.group(1)),
            "done": 'data-finished="finished"' in card.split("match-ticker-card&#95;&#95;opponents")[0],
            "format": _text(head.group(1)) if head else "",
            "teams": opps,
            "event": _text(tour.group(2)) if tour else "",
            "event_url": ("https://liquipedia.net" + html.unescape(tour.group(1))) if tour else "",
        }
        sig = (m["time"], opps[0]["name"], opps[1]["name"])
        if sig in seen:
            continue
        seen.add(sig)
        out.append(m)
    return out


# ----- one row per match, whichever feed it came from -----

# words that don't tell two teams apart ("Sharper Esport" is "Sharper Esports")
_FILLER = {"esports", "esport", "gaming", "team", "club", "gg", "official"}
_TBD = {"", "tbd", "tba", "tbc", "bye"}
# which feed a row keeps when several have the same match: VLR, then Liquipedia, then PandaScore
_RANK = {"vlr": 0, "": 1, "pandascore": 2}
WINDOW = 6 * 3600


def _compact(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def core(name):
    """A team name without the filler words: 'Sharper Esport' and 'Sharper Esports' -> 'sharper'."""
    words = re.findall(r"[a-z0-9]+", (name or "").lower())
    return "".join(w for w in words if w not in _FILLER) or "".join(words)


def placeholder(t):
    return core(t.get("name")) in _TBD


def same_team(a, b):
    """Two teams from different feeds are one team: same org, same name, or one's tag is the other's name or tag."""
    if placeholder(a) or placeholder(b):
        return False
    if a.get("org") and a.get("org") == b.get("org"):
        return True
    if core(a.get("name")) == core(b.get("name")):
        return True
    tags = lambda t: {_compact(t.get("short"))} - {"", _compact(t.get("name"))}
    names = lambda t: {_compact(t.get("name")), core(t.get("name"))}
    return bool(tags(a) & (tags(b) | names(b)) or tags(b) & names(a))


def pairing(a, b):
    """How a's two teams line up with b's: (0, 1) straight, (1, 0) swapped, None when it isn't the same match.
    Both sides must agree, except a TBD slot, which only goes with the other row when the times are close."""
    if a.get("ffa") or b.get("ffa") or len(a.get("teams") or []) != 2 or len(b.get("teams") or []) != 2:
        return None
    if a.get("game") != b.get("game") or abs(a["time"] - b["time"]) >= WINDOW:
        return None
    if a.get("vlr") and b.get("vlr") and a["vlr"] != b["vlr"]:
        return None
    if a.get("vlr") and a.get("vlr") == b.get("vlr"):
        return (0, 1) if core(a["teams"][0]["name"]) != core(b["teams"][1]["name"]) else (1, 0)
    for order in ((0, 1), (1, 0)):
        real = 0
        for i, j in enumerate(order):
            x, y = a["teams"][i], b["teams"][j]
            if same_team(x, y):
                real += 1
            elif not ((placeholder(x) or placeholder(y)) and abs(a["time"] - b["time"]) <= 5400):
                break
        else:
            if real:
                return order
    return None


def _rank(m):
    src = m.get("source") or ("vlr" if m.get("vlr") else "")
    return _RANK.get(src, 1)


def _stage(m):
    return 2 if m.get("done") else 1 if m.get("live") else 0


def absorb(keep, other, order):
    """keep stays on the board and takes what other knows that it doesn't."""
    for i, j in enumerate(order):
        x, y = keep["teams"][i], other["teams"][j]
        if placeholder(x) and not placeholder(y):
            keep["teams"][i] = x = dict(y, score=x.get("score", ""), won=x.get("won", False))
        x["org"] = x.get("org") or y.get("org", "")
    if _rank(other) == 1 and other.get("event"):
        # Liquipedia names events properly and links our tournament page
        keep["event"], keep["event_url"] = other["event"], other.get("event_url", "")
    for k in ("event_url", "maps", "stage", "format", "event"):
        if not keep.get(k) and other.get(k):
            keep[k] = other[k]
    if not keep.get("games_won") and other.get("games_won"):
        # each game's winner by side, turned to keep's order of the two teams
        flip = {j: i for i, j in enumerate(order)}
        keep["games_won"] = [dict(g, w=flip.get(g["w"], -1)) for g in other["games_won"]]
    # a feed that's further along (live, or finished) has the fresher score
    ahead = _stage(other) > _stage(keep) or (_stage(other) == 1 == _stage(keep) and _rank(other) > _rank(keep) == 1)
    if ahead:
        for i, j in enumerate(order):
            keep["teams"][i]["score"] = other["teams"][j].get("score", "")
            keep["teams"][i]["won"] = other["teams"][j].get("won", False)
        keep["done"], keep["live"] = other.get("done", False), other.get("live", False)


def collapse(rows):
    """One row per real match across every feed and title. Rows from the same feed are never folded,
    so two meetings of the same teams in a day both stay."""
    kept, by = [], {}
    for m in sorted(rows, key=lambda m: (_rank(m), m.get("time", 0))):
        if m.get("ffa") or len(m.get("teams") or []) != 2:
            kept.append(m)
            continue
        best = None
        for k in by.get(m.get("game"), []):
            if _rank(k) == _rank(m) or _rank(m) in k["_from"]:
                continue
            order = pairing(k, m)
            if order and (best is None or abs(k["time"] - m["time"]) < abs(best[0]["time"] - m["time"])):
                best = (k, order)
        if best:
            absorb(best[0], m, best[1])
            best[0]["_from"].add(_rank(m))
            continue
        m = dict(m, teams=[dict(t) for t in m["teams"]], _from=set())
        by.setdefault(m.get("game"), []).append(m)
        kept.append(m)
    for m in kept:
        m.pop("_from", None)
    kept.sort(key=lambda m: m.get("time", 0))
    return kept
