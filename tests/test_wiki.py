import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "pipeline"))
import wiki  # noqa: E402

ROW = ("{{Transfer Row|date=2026-10-31|name=Jinggg|flag=sg|team1=Paper Rex|team2=|"
       "ref={{TRef|url=https://x.com/a|title=Thanks|author='''Paper Rex'''}}}}")

CARD = ('<div class="match-ticker-card" data-match-timestamp="1796601600"><div class="match-ticker-card&#95;&#95;header">'
        '<span class="match-info-countdown"><span class="timer-object" data-finished="finished">x</span></span><div>Bo3</div></div>'
        '<div class="match-ticker-card&#95;&#95;opponents"><div class="match-ticker-card&#95;&#95;opponent winner"><div class="block-team">'
        '<span class="name team-name-dynamic"><a href="/v/S8UL" title="S8UL Esports"><div class="team-shortname">S8UL</div>'
        '<div class="team-name">S8UL Esports</div></a></span></div><div class="match-ticker-card&#95;&#95;opponent-score">2</div></div>'
        '<div class="match-ticker-card&#95;&#95;opponent"><div class="block-team"><span class="name team-name-dynamic">'
        '<a href="/v/GE" title="Global Esports"><div class="team-name">Global Esports</div></a></span></div>'
        '<div class="match-ticker-card&#95;&#95;opponent-score">1</div></div></div>'
        '<div class="match-ticker-card-tournament"><span class="match-ticker-card-tournament-name">'
        '<a href="/v/VCL" title="VCL">VCL South Asia</a></span></div></div>')


class Wiki(unittest.TestCase):
    def test_transfer_row(self):
        r = wiki.templates(ROW, "Transfer Row")[0]
        self.assertEqual(r["name"], "Jinggg")
        self.assertEqual(r["team1"], "Paper Rex")
        self.assertEqual(wiki.templates(r["ref"], "TRef")[0]["url"], "https://x.com/a")

    def test_plain(self):
        self.assertEqual(wiki.plain("{{Flag|in}} [[Smxkie|Smxkie]] <!-- x -->"), "Smxkie")

    def test_match_card(self):
        m = wiki.match_cards(CARD)[0]
        self.assertTrue(m["done"])
        self.assertEqual([t["name"] for t in m["teams"]], ["S8UL Esports", "Global Esports"])
        self.assertEqual([t["score"] for t in m["teams"]], ["2", "1"])
        self.assertEqual([t["won"] for t in m["teams"]], [True, False])
        self.assertEqual(m["event"], "VCL South Asia")



def team(name, short="", org="", score=""):
    return {"name": name, "short": short or name, "org": org, "score": score, "won": False}


def match(t, a, b, game="valorant", **kw):
    return dict({"game": game, "time": t, "done": False, "live": False, "event": "", "event_url": "", "teams": [a, b]}, **kw)


class OneRowPerMatch(unittest.TestCase):
    T = 1797494400

    def test_tags_and_full_names(self):
        # the 17 Dec board: PandaScore's RXS vs SPE and VLR's full names were two rows
        panda = match(self.T, team("Revenant XSpark", "RXS", "revenant-xspark"), team("Sharper Esport", "SPE"),
                      source="pandascore", event="VCT Pacific Kickoff - Last Chance Qualifier 2026")
        v = match(self.T, team("Sharper Esports"), team("Revenant XSpark"), source="vlr", vlr=801733,
                  event="VCT 2027: Pacific Kickoff - Last Chance")
        out = wiki.collapse([panda, v])
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["vlr"], 801733)
        self.assertEqual(out[0]["event"], "VCT 2027: Pacific Kickoff - Last Chance")
        self.assertEqual(out[0]["teams"][1]["org"], "revenant-xspark")

    def test_every_title_and_spelling(self):
        lp = match(self.T, team("Kryon", "KRN"), team("SIGN Esports", "SIGN", "sign"), event="VCL SA", event_url="u")
        v = match(self.T + 3600, team("SIGN Esports", "SGN", "sign", "2"), team("Kryon Esports", "KRN", "kryon", "1"),
                  source="vlr", vlr=7, done=True)
        cs = match(self.T, team("Gods Reign", "GR", "gods-reign"), team("Team Voca", "VOCA"), game="cs2")
        cs_panda = match(self.T + 600, team("GR"), team("Voca Gaming", "VOCA"), game="cs2", source="pandascore", live=True)
        cs_panda["teams"][0]["score"] = "1"
        out = wiki.collapse([lp, v, cs, cs_panda])
        self.assertEqual(len(out), 2)
        val = [m for m in out if m["game"] == "valorant"][0]
        self.assertEqual((val["vlr"], val["event"], val["event_url"]), (7, "VCL SA", "u"))
        cs2 = [m for m in out if m["game"] == "cs2"][0]
        self.assertTrue(cs2["live"])
        self.assertEqual(cs2["teams"][0]["score"], "1")

    def test_different_matches_stay(self):
        a, b, c = team("Gods Reign", org="gods-reign"), team("Global Esports"), team("Velocity Gaming")
        rows = [
            match(self.T, a, b),                                    # Liquipedia
            match(self.T + 4 * 3600, a, b, source="pandascore"),    # a rematch later that day, near the second one
            match(self.T + 4 * 3600 + 60, a, b),                    # Liquipedia's rematch
            match(self.T, a, c, game="cs2"),                        # another title
            match(self.T, team("Gods Reign B"), team("Global Esports B"), source="pandascore"),
            match(self.T, a, b, source="vlr", vlr=1), match(self.T + 3600, a, b, source="vlr", vlr=2),
        ]
        out = wiki.collapse(rows)
        # VLR's two meetings stay apart, each soaks up one Liquipedia row; PandaScore's rematch joins one of them
        self.assertEqual(len(out), 4)
        self.assertEqual(sorted(m.get("vlr", 0) for m in out), [0, 0, 1, 2])

    def test_tbd_slot(self):
        lp = match(self.T, team("RNTX", org="revenant-xspark"), team("TBD"))
        v = match(self.T + 1800, team("Revenant XSpark", "RXS", "revenant-xspark"), team("Kryon Esports"), source="vlr", vlr=9)
        late = match(self.T + 3 * 3600, team("TBD"), team("Revenant XSpark", org="revenant-xspark"), source="pandascore")
        out = wiki.collapse([lp, v, late])
        self.assertEqual(len(out), 2)
        self.assertEqual(out[0]["teams"][1]["name"], "Kryon Esports")

if __name__ == "__main__":
    unittest.main()
