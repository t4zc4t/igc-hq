"""Each player's own results, read from their Liquipedia Results page.

Team pages only show recent results and players move between teams (some long gone),
so credit for a finish comes from the player's own history: the team they played for
at that event, the place, tier and prize. One page render per player, so pages are
fetched a few at a time and kept for 30 days.

usage: python pipeline/careers.py [how many pages this run]
"""
import glob
import json
import os
import re
import sys
import time

from bs4 import BeautifulSoup

import lp
from titles import TITLES

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data")
FILE = os.path.join(DATA, "careers.json")
KEEP = 30 * 86400
WIKI = {t["id"]: t["wiki"] for t in TITLES}


def load():
    try:
        with open(FILE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save(data):
    with open(FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def clean(s):
    return " ".join((s or "").split())


def parse(html):
    """Rows of [date, place, tier, event, team] plus prize in USD."""
    soup = BeautifulSoup(html, "html.parser")
    out = []
    for tr in soup.select("tr"):
        tds = tr.find_all("td", recursive=False)
        if len(tds) < 5 or not re.match(r"\d{4}-\d\d-\d\d$", clean(tds[0].get_text())):
            continue
        date, place, tier = (clean(td.get_text()) for td in tds[:3])
        event = team = ""
        for td in tds[3:]:
            if not event and td.find("a") and clean(td.get_text()):
                event = clean(td.get("data-sort-value") or td.get_text())
                continue
            if event and td.select_one(".block-team, .team-template-team-short, .team-template-text, a"):
                a = td.select_one(".name a") or td.find("a")
                team = clean((a.get("title") if a else "") or td.get("data-sort-value") or td.get_text()).replace(" (page does not exist)", "")
                break
        prize = clean(tds[-1].get_text())
        usd = re.sub(r"[^0-9.]", "", prize.split("₹")[0]) if prize.startswith("$") else ""
        if event:
            out.append([date, place, tier, event, team, round(float(usd)) if usd else 0])
    return out


def fetch(game, pid):
    data = lp.call(WIKI[game], {"action": "parse", "page": pid + "/Results", "prop": "text", "redirects": "1"}, parse=True)
    html = (data.get("parse") or {}).get("text")
    return parse(html) if html else None


def read(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def everyone():
    """Players on our rosters now plus everyone who ever played for our squads."""
    out = {p["game"] + "~" + p["id"] for p in read(os.path.join(DATA, "players.json"), []) if p.get("id")}
    for f in glob.glob(os.path.join(DATA, "teams", "*.json")):
        game = os.path.basename(f).split("--", 1)[0]
        doc = read(f, {})
        for r in doc.get("roster", []) + doc.get("former", []):
            if r.get("id"):
                out.add(game + "~" + r["id"])
    return {k for k in out if k.split("~", 1)[0] in WIKI}


def refresh(budget, want=None):
    """Fetch up to `budget` pages: players never read first (the ones already known abroad
    at the front), then the oldest."""
    data = load()
    now = time.time()
    if not want:
        want = everyone()
        data = {k: v for k, v in data.items() if k in want}  # players we no longer follow drop out
    known = {c["game"] + "~" + c["id"]: c.get("abroad", 0) for c in read(os.path.join(DATA, "intl.json"), {}).get("carriers", [])}
    order = {t["id"]: i for i, t in enumerate(TITLES)}
    todo = sorted((k for k in want if now - data.get(k, {}).get("at", 0) > KEEP),
                  key=lambda k: (data.get(k, {}).get("at", 0), -known.get(k, 0), order[k.split("~", 1)[0]], k))
    done = 0
    for k in todo[:budget]:
        game, pid = k.split("~", 1)
        try:
            rows = fetch(game, pid)
        except Exception as e:  # one player failing shouldn't stop the rest
            print("career failed", k, e, flush=True)
            if "429" in str(e):
                break
            continue
        old = data.get(k, {}).get("rows") or []
        data[k] = {"at": int(now), "rows": rows if rows is not None else old}
        done += 1
        if done % 10 == 0:
            save(data)
    save(data)
    print("careers read", done, "of", len(todo), "due;", len(data), "on file", flush=True)
    return data


if __name__ == "__main__":
    picked = {a for a in sys.argv[2:]}  # game~id to read just these
    refresh(int(sys.argv[1]) if len(sys.argv) > 1 else 20, picked or None)
