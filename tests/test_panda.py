import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "pipeline"))
import panda  # noqa: E402


MATCH = {
    "status": "running", "begin_at": "2026-12-14T12:00:00Z", "number_of_games": 3, "winner_id": None,
    "league": {"name": "ESL"}, "serie": {"full_name": "Challenger League 2026"},
    "opponents": [{"opponent": {"id": 1, "name": "Gods Reign", "acronym": "GR"}},
                  {"opponent": {"id": 2, "name": "Other Team", "acronym": "OT"}}],
    "results": [{"team_id": 1, "score": 1}, {"team_id": 2, "score": 0}],
}


class Panda(unittest.TestCase):
    def test_row(self):
        r = panda.row(MATCH, "cs2", {1: "gods-reign"})
        self.assertTrue(r["live"])
        self.assertEqual(r["format"], "Bo3")
        self.assertEqual(r["teams"][0]["org"], "gods-reign")
        self.assertEqual(r["teams"][0]["score"], "1")

    def test_merge_updates_score_and_adds_new(self):
        lp = [{"game": "cs2", "time": panda.stamp("2026-12-14T12:05:00Z"), "done": False, "event": "x",
               "teams": [{"name": "Gods Reign", "score": "", "won": False}, {"name": "Other Team", "score": "", "won": False}]}]
        p = panda.row(MATCH, "cs2", {1: "gods-reign"})
        new = dict(p, teams=[dict(t, name=t["name"] + " B") for t in p["teams"]])
        out = panda.merge(lp, [p, new])
        self.assertEqual(len(out), 2)
        self.assertEqual(out[0]["teams"][0]["score"], "1")
        self.assertTrue(out[0]["live"])


if __name__ == "__main__":
    unittest.main()
