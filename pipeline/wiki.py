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
