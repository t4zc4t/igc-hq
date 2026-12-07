import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "pipeline"))
import deep  # noqa: E402
import scrape  # noqa: E402

RESULTS = """<h3>Results</h3><table class="table2__table"><tr><th>Date</th><th>Place</th><th>Tier</th>
<th colspan="2">Tournament</th><th colspan="2">Result</th><th>Prize</th></tr>
<tr><td>2026-11-22</td><td>3rd</td><td>B-Tier</td><td></td><td>Predator League India 2027</td>
<td>2 : 0</td><td>GOC</td><td>$809.23</td></tr></table>"""

BR = """<h3>Group A</h3><div class="panel-table">
<div class="panel-table__row"><div class="panel-table__cell cell--rank">Rank</div></div>
<div class="panel-table__row"><div class="panel-table__cell cell--rank">1st</div>
<div class="panel-table__cell cell--team"><div class="block-team"><span class="name"><div class="team-shortname">GE</div><div class="team-name">GodLike Esports</div></span></div></div>
<div class="panel-table__cell cell--total-points">86</div>
<div class="panel-table__cell cell--game-container"><div class="panel-table__cell cell--game">
<div class="panel-table__cell panel-table__cell__game-placement">1</div><div class="panel-table__cell panel-table__cell__game-kills">12</div></div></div></div></div>"""

BRACKET = """<h3>Playoffs</h3><div class="brkts-bracket"><div class="brkts-match">
<div aria-label="S8UL Esports" class="brkts-opponent-entry"><div class="brkts-opponent-score-inner">3</div></div>
<div aria-label="Orangutan" class="brkts-opponent-entry"><div class="brkts-opponent-score-inner">1</div></div></div></div>"""


class Scrape(unittest.TestCase):
    def test_team_results_line_up(self):
        r = deep.team_doc(RESULTS)["results"][0]
        self.assertEqual((r["place"], r["event"], r["result"], r["prize"]),
                         ("3rd", "Predator League India 2027", "2 : 0 vs GOC", "$809.23"))

    def test_points_table(self):
        t = scrape.page(BR)["sections"][0]
        self.assertEqual(t["kind"], "br")
        row = t["rows"][0]
        self.assertEqual((row["team"], row["short"], row["pts"], row["games"]), ("GodLike Esports", "GE", "86", [["1", "12"]]))

    def test_bracket_winner(self):
        g = scrape.page(BRACKET)["sections"][0]["games"][0]
        self.assertEqual([s["team"] for s in g], ["S8UL Esports", "Orangutan"])
        self.assertEqual([s["won"] for s in g], [True, False])


if __name__ == "__main__":
    unittest.main()
