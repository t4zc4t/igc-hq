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


if __name__ == "__main__":
    unittest.main()
