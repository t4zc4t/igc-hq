import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "pipeline"))
import update  # noqa: E402


def lobby(t, n, done=True):
    return {"ffa": True, "time": t, "done": done, "event": "ALGS", "stage": "Grand Final - Game #%d" % n, "format": "",
            "places": [{"name": "Team Vision", "page": "Team Vision", "short": "TV"}], "teams": []}


class Sittings(unittest.TestCase):
    def test_one_row_per_sitting(self):
        # 9 maps from 19:30 IST to 00:30 IST the next day, then a second day's maps
        t = 1783611000
        day1 = [lobby(t + i * 2400, i + 1) for i in range(9)]
        day2 = [lobby(t + 86400 + i * 2400, 10 + i, False) for i in range(3)]
        cards = iter([day2, day1])
        render, read = update.lp.render, update.wiki.match_cards
        update.lp.render, update.wiki.match_cards = (lambda wiki, text: ""), (lambda page: next(cards))
        try:
            out = update.matches({"id": "apex", "wiki": "apexlegends"}, {}, ["Team Vision"])
        finally:
            update.lp.render, update.wiki.match_cards = render, read
        self.assertEqual([(m["games"], m["done"]) for m in out], [(9, True), (3, False)])
        self.assertNotIn("_maps", out[0])


if __name__ == "__main__":
    unittest.main()
