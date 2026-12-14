"""Which titles need a fresh match read.

Reading a title's matches is a page render, one every 30 seconds, so it only happens when
something could have moved: a tracked event page or one of its match pages was edited,
a match is live or about to start, or the title hasn't been read for six hours.
Liquipedia's recent changes list is a cheap call, so asking costs almost nothing.
"""
import datetime as dt
import json
import os
import re
import time
import urllib.parse

import lp

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data")
FILE = os.path.join(DATA, "changes.json")
FORCE = 6 * 3600
SOON = 20 * 60
LIVE = 5 * 3600


def load():
    try:
        with open(FILE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save(state):
    with open(FILE, "w", encoding="utf-8", newline="\n") as f:
        json.dump(state, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")


def iso(ts):
    return dt.datetime.fromtimestamp(ts, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def page_of(url):
    """'https://liquipedia.net/valorant/VCT/2027/Kickoff#x' -> 'VCT/2027/Kickoff'"""
    if "liquipedia.net/" not in (url or ""):
        return ""
    path = url.split("#")[0].split("liquipedia.net/", 1)[1].split("/", 1)[-1]
    return urllib.parse.unquote(path).replace("_", " ")


def edited(wiki, since):
    """Titles edited on a wiki since a time (main and match namespaces), newest first."""
    out, cont = [], {}
    for _ in range(4):
        data = lp.call(wiki, dict({"action": "query", "list": "recentchanges", "rcprop": "title|timestamp",
                                   "rclimit": "500", "rcnamespace": "0|130", "rcend": iso(since)}, **cont))
        out += [r["title"] for r in data.get("query", {}).get("recentchanges", [])]
        cont = data.get("continue") or {}
        if not cont:
            break
    return set(out)


def brackets(wiki, pages, state):
    """Match ids used on each tracked event page ('Match:ID <bracket>_...'), read from wikitext once."""
    known = state.setdefault("brackets", {})
    todo = [p for p in pages if p not in known]
    if todo:
        for title, text in lp.wikitext(wiki, todo).items():
            known[title] = sorted(set(re.findall(r"\|\s*id\s*=\s*([A-Za-z0-9]{10})\b", text)))
        for p in todo:
            known.setdefault(p, [])
    return {b for p in pages for b in known.get(p, [])}


def due(t, old, events, state, now=None):
    """(read now?, why) for one title. `old` are its rows on file, `events` its tracked event pages."""
    now = now or time.time()
    s = state.setdefault(t["id"], {})
    last = s.get("read", 0)
    if now - last > FORCE:
        return True, "six hours"
    for m in old:
        if m.get("done"):
            continue
        if m["time"] - SOON <= now <= m["time"] + LIVE:
            return True, "live or starting"
    since = s.get("checked") or last
    try:
        changed = edited(t["wiki"], since - 60)
    except Exception as e:  # can't ask, so read to be safe
        return True, "change list failed: %s" % e
    s["checked"] = int(now)
    if not changed:
        return False, "no edits"
    pages = sorted(p for p in events if p)
    for c in changed:
        for p in pages:
            if c == p or c.startswith(p + "/") or p.startswith(c + "/"):
                # a page we track changed: its brackets may have new ids, read them again
                s.get("brackets", {}).pop(p, None)
                return True, "edited: " + c
    ids = brackets(t["wiki"], pages, s)
    for c in changed:
        if c.startswith("Match:ID ") and c[9:19] in ids:
            return True, "match edited: " + c
    return False, "%d edits, none ours" % len(changed)


def tracked(rows, events_on_file, game, now=None):
    """Event pages worth watching for a title: events of recent and coming matches, and listed events with Indian teams."""
    now = now or time.time()
    out = set()
    for m in rows:
        if m["game"] == game and now - 3 * 86400 <= m["time"] <= now + 21 * 86400:
            out.add(page_of(m.get("event_url")))
    for e in events_on_file:
        if e.get("game") == game and e.get("orgs") and e.get("state") != "completed":
            out.add(page_of(e.get("url")))
    out.discard("")
    return out
