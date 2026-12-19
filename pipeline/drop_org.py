"""Take one org out of every data file (an org Liquipedia files as Indian that isn't). Usage: drop_org.py <slug>"""
import glob
import json
import os
import sys

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data")


def scrub(v, slug):
    if isinstance(v, dict):
        if v.get("slug") == slug:
            return None
        out = {}
        for k, x in v.items():
            if k == slug:
                continue
            if x == slug and k in ("org", "to_org", "from_org", "winner_org"):
                out[k] = ""
                continue
            y = scrub(x, slug)
            if y is not None:
                out[k] = y
        return out
    if isinstance(v, list):
        out = []
        for x in v:
            if x == slug:
                continue
            # finishes rows start with the org slug
            if isinstance(x, list) and x and x[0] == slug:
                continue
            y = scrub(x, slug)
            if y is not None:
                out.append(y)
        return out
    return v


def main(slug):
    changed = 0
    for f in glob.glob(os.path.join(DATA, "**", "*.json"), recursive=True):
        raw = open(f, encoding="utf-8").read()
        if f'"{slug}"' not in raw:
            continue
        doc = json.loads(raw)
        new = scrub(doc, slug)
        if new != doc:
            # keep each file's own layout: the pipeline writes most with one-space indents
            pretty = raw[:2] in ("[\n", "{\n")
            text = json.dumps(new, ensure_ascii=False, indent=1, sort_keys=True) + "\n" if pretty else json.dumps(new, ensure_ascii=False, separators=(",", ":"))
            with open(f, "w", encoding="utf-8", newline="\n") as out:
                out.write(text)
            changed += 1
            print("scrubbed", os.path.relpath(f, DATA))
    print(changed, "files")


if __name__ == "__main__":
    main(sys.argv[1])
