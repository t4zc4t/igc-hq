"""Small Liquipedia API client that keeps to their terms.

One request every 2 seconds, one parse every 30, a named User-Agent and gzip.
"""
import gzip
import os
import json
import time
import urllib.parse
import urllib.request

AGENT = "IGCHQ/1.0 (https://igc-hq.pages.dev; https://github.com/t4zc4t/igc-hq)"
BASE = "https://liquipedia.net/{wiki}/api.php"

_last = 0.0
_last_parse = 0.0


def _wait(parse):
    global _last, _last_parse
    now = time.monotonic()
    gap = 2.1 - (now - _last)
    if parse:
        gap = max(gap, 30.5 - (now - _last_parse))
    if gap > 0:
        time.sleep(gap)
    _last = time.monotonic()
    if parse:
        _last_parse = _last


def call(wiki, params, parse=False):
    params = dict(params, format="json", formatversion="2")
    url = BASE.format(wiki=wiki)
    body = urllib.parse.urlencode(params)
    tries = int(os.environ.get("LP_TRIES", "5"))  # the live loop gives up sooner and moves to a fresh runner
    for attempt in range(tries):
        _wait(parse)
        if len(body) > 1500:
            req = urllib.request.Request(url, data=body.encode(), headers={
                "User-Agent": AGENT, "Accept-Encoding": "gzip",
                "Content-Type": "application/x-www-form-urlencoded"})
        else:
            req = urllib.request.Request(url + "?" + body, headers={"User-Agent": AGENT, "Accept-Encoding": "gzip"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
                return json.loads(raw)
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < tries - 1:
                # back off harder each time; Liquipedia's Retry-After wins when it asks for longer
                wait = max(60 * 2 ** attempt, int(e.headers.get("Retry-After", "0") or 0))
                print("liquipedia", e.code, "waiting", min(wait, 300), "s", flush=True)
                time.sleep(min(wait, 300))
                continue
            raise
    return {}


def wikitext(wiki, titles):
    """Wikitext for up to 50 titles a call. Returns {title: text}."""
    out = {}
    titles = list(dict.fromkeys(titles))
    for i in range(0, len(titles), 50):
        data = call(wiki, {
            "action": "query", "prop": "revisions", "rvprop": "content",
            "rvslots": "main", "redirects": "1", "titles": "|".join(titles[i:i + 50]),
        })
        q = data.get("query", {})
        back = {r["to"]: r["from"] for r in q.get("redirects", [])}
        for p in q.get("pages", []):
            revs = p.get("revisions")
            if revs:
                text = revs[0]["slots"]["main"]["content"]
                out[p["title"]] = text
                if p["title"] in back:
                    out[back[p["title"]]] = text
    return out


def category(wiki, name):
    titles, cont = [], {}
    while True:
        data = call(wiki, dict({"action": "query", "list": "categorymembers",
                                "cmtitle": "Category:" + name, "cmlimit": "500",
                                "cmnamespace": "0"}, **cont))
        titles += [m["title"] for m in data.get("query", {}).get("categorymembers", [])]
        if "continue" not in data:
            return titles
        cont = {"cmcontinue": data["continue"]["cmcontinue"]}


def prefix(wiki, start):
    data = call(wiki, {"action": "query", "list": "allpages", "apprefix": start, "aplimit": "50"})
    return [p["title"] for p in data.get("query", {}).get("allpages", [])]


def download(url, path):
    """Save one file (a logo) to path, same spacing as API calls."""
    _wait(False)
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    with open(path, "wb") as f:
        f.write(data)


def image_urls(names, width):
    """Thumbnail urls for logo files, which all live on the commons wiki."""
    out = {}
    names = list(dict.fromkeys(names))
    for i in range(0, len(names), 50):
        data = call("commons", {"action": "query", "prop": "imageinfo", "iiprop": "url",
                                "iiurlwidth": str(width),
                                "titles": "|".join("File:" + n for n in names[i:i + 50])})
        q = data.get("query", {})
        back = {n["to"]: n["from"] for n in q.get("normalized", [])}
        for p in q.get("pages", []):
            info = (p.get("imageinfo") or [{}])[0]
            url = info.get("thumburl") or info.get("url")
            if url:
                out[back.get(p["title"], p["title"])[5:]] = url
    return out


def icons(wiki, teams):
    """Liquipedia's own small team icons via the TeamIcon template: {team: (light, dark)} file names.
    One expand covers every team, and counts as a parse."""
    import re
    out = {}
    teams = list(dict.fromkeys(teams))
    for i in range(0, len(teams), 120):
        chunk = teams[i:i + 120]
        data = call(wiki, {"action": "expandtemplates", "prop": "wikitext",
                           "text": "\n".join("{{TeamIcon|%s}}" % t for t in chunk)}, parse=True)
        lines = data.get("expandtemplates", {}).get("wikitext", "").split("\n")
        for team, line in zip(chunk, lines):
            light = re.search(r"lightmode\">\[\[File:([^|\]]+)", line)
            dark = re.search(r"darkmode\">\[\[File:([^|\]]+)", line)
            one = re.search(r"\[\[File:([^|\]]+)", line)
            if light or one:
                out[team] = ((light or one).group(1).strip(), dark.group(1).strip() if dark else "")
    return out


def render_page(wiki, page):
    """Rendered html of one page (counts as a parse)."""
    data = call(wiki, {"action": "parse", "page": page.replace(" ", "_"), "prop": "text", "redirects": "1"}, parse=True)
    return data.get("parse", {}).get("text", "")


def render(wiki, text):
    """Expand wikitext on Liquipedia (counts as a parse)."""
    data = call(wiki, {"action": "parse", "title": "Liquipedia:Matches", "contentmodel": "wikitext",
                       "prop": "text", "text": text}, parse=True)
    return data.get("parse", {}).get("text", "")
