"""Checks every org and title after a data run and prints anything that looks off.

Run on its own (python pipeline/audit.py) or at the end of update.py. Exits 0 either way,
it's a report, not a gate.
"""
import datetime as dt
import json
import os
import re

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data")
BR = {"bgmi", "freefire", "apex"}


def load(name, default):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def fid(game, page):
    return game + "--" + re.sub(r"[^a-z0-9]+", "-", page.lower()).strip("-")


def ev_id(m):
    url = (m.get("event_url") or "").split("#")[0]
    if "liquipedia.net/" not in url:
        return ""
    page = url.split("liquipedia.net/", 1)[1].split("/", 1)[-1]
    return fid(m["game"], page.replace("_", " "))


def inside(eid, t):
    return eid and (eid == t["id"] or eid.startswith(t["id"] + "-") or t["id"].startswith(eid + "-"))


def has_prize(tid):
    doc = load(os.path.join("t", tid + ".json"), {})
    return any(sec.get("kind") == "prize" and (sec.get("heads") or [""])[0].lower() == "place" for sec in doc.get("sections", []))


def audit(today=None):
    today = today or dt.date.today()
    iso = today.isoformat()
    orgs = load("orgs.json", [])
    matches = load("matches.json", [])
    ts = load("tournaments.json", [])
    events = load("events.json", [])
    placed = load("results.json", [])
    issues = []

    # tournaments: dates and states that can't be right
    for t in ts:
        if not t.get("start"):
            issues.append("tournament %s has no dates" % t["id"])
        elif t["state"] == "ongoing" and t.get("end") and t["end"] < iso:
            issues.append("tournament %s still ongoing after %s" % (t["id"], t["end"]))
    copied = {t["id"] for t in ts}
    for e in events:
        if e.get("orgs") and e["state"] != "completed":
            page = e["url"].split("liquipedia.net/", 1)[-1].split("/", 1)[-1]
            if fid(e["game"], page.replace("_", " ")) not in copied:
                issues.append("event %s (%s) has Indian teams %s but no copy yet" % (e["name"], e["game"], ", ".join(e["orgs"][:5])))

    # every active org, every title it plays
    for o in orgs:
        if not o.get("active"):
            continue
        slug = o["slug"]
        for game in o["games"]:
            h2h = [m for m in matches if m["game"] == game and not m.get("ffa") and any(x.get("org") == slug for x in m.get("teams", []))]
            in_ts = [t for t in ts if t["game"] == game and slug in (t.get("orgs") or [])]
            br = [m for m in matches if m.get("ffa") and m["game"] == game and any(inside(ev_id(m), t) for t in in_ts)]
            if game in BR and in_ts and not br and any(t["state"] != "upcoming" for t in in_ts):
                issues.append("%s plays %s events (%s) but none of their lobbies are linked" % (slug, game, in_ts[0]["id"]))
            if game not in BR and in_ts and not h2h and any(t["state"] == "ongoing" for t in in_ts):
                issues.append("%s is in a running %s event but has no %s matches" % (slug, game, game))
            fin = [r for r in placed if r["org"] == slug and r["game"] == game]
            # only events whose copy has a prize table can say where a team finished
            done_ts = [t for t in in_ts if t["state"] == "completed" and has_prize(t["id"])]
            for t in done_ts:
                if not any(r["tid"] == t["id"] or r["event"] in (t.get("full"), t.get("name")) for r in fin):
                    issues.append("%s finished %s but has no placing from it" % (slug, t["id"]))
    # matches with an org name nobody knows
    known = {o["slug"] for o in orgs}
    stray = {x["org"] for m in matches for x in m.get("teams", []) if x.get("org") and x["org"] not in known}
    for s in sorted(stray):
        issues.append("matches point at unknown org %s" % s)
    return issues


if __name__ == "__main__":
    found = audit()
    for line in found:
        print("check:", line)
    print("check: %d things to look at" % len(found))
