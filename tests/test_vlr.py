import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "pipeline"))
import vlr  # noqa: E402

ROW = '''<div class="wf-label mod-large">Thu, December 17, 2026 </div><div class="wf-card">
<a href="/801733/rntx-vs-krn" class="wf-module-item match-item mod-color"><div class="match-item-time">2:00 AM</div>
<div class="match-item-vs"><div class="match-item-vs-team mod-winner"><div class="match-item-vs-team-name"><div class="text-of"><span class="flag mod-in"></span>Revenant XSpark</div>
</div><div class="match-item-vs-team-score js-spoiler">2</div></div><div class="match-item-vs-team "><div class="match-item-vs-team-name"><div class="text-of">
<span class="flag mod-in"></span>Kryon Esports</div></div><div class="match-item-vs-team-score js-spoiler">1</div></div></div>
<div class="match-item-eta"><div class="ml"><div class="ml-status">LIVE</div></div></div>
<div class="match-item-event text-of"><div class="match-item-event-series text-of">Main Event&ndash;Upper Semifinals</div>VCT 2027: Pacific Kickoff - Last Chance</div></a></div>'''


class VlrTest(unittest.TestCase):
    def test_list_clock_is_calibrated(self):
        # the list says 1:30 PM (IST here), the match page stamp says 03:00 US Eastern: 08:00 UTC
        wall = vlr.list_time("Thu, December 17, 2026", "1:30 PM")
        vlr._gap.clear()
        vlr.page = lambda path: '<div data-utc-ts="2026-12-17 03:00:00">'
        self.assertEqual(wall - vlr.gap(1, wall), 1797494400)
        vlr._gap.clear()

    def test_schedule_row(self):
        vlr.page = lambda path: ROW
        r = vlr.schedule("/matches")[0]
        self.assertEqual((r["vlr"], r["names"], r["scores"], r["status"], r["tbd"]), (801733, ["Revenant XSpark", "Kryon Esports"], ["2", "1"], "live", False))
        self.assertEqual(r["event"], "VCT 2027: Pacific Kickoff - Last Chance")

    def test_merge_prefers_vlr(self):
        lp = [{"game": "valorant", "time": 1000, "event": "Kickoff", "event_url": "u",
               "teams": [{"name": "Revenant XSpark", "org": "revenant-xspark"}, {"name": "Kryon Esports", "org": ""}]}]
        v = [{"game": "valorant", "time": 1000 + 3600, "event": "x", "vlr": 5,
              "teams": [{"name": "Kryon Esports", "org": "kryon-esports"}, {"name": "Revenant XSpark", "org": ""}]}]
        out = vlr.merge(lp, v)
        self.assertEqual(len(out), 1)
        self.assertEqual((out[0]["vlr"], out[0]["event"], out[0]["event_url"]), (5, "Kickoff", "u"))
        self.assertEqual(out[0]["teams"][1]["org"], "revenant-xspark")


if __name__ == "__main__":
    unittest.main()
