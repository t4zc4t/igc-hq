import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "pipeline"))
import valo  # noqa: E402

CARD = {"teams": [{"id": 1, "name": "Revenant XSpark", "tag": "RNTX"}, {"id": 2, "name": "Kryon Esports", "tag": "KRN"}],
        "maps": [{"map": "Bind", "scores": [{"score": "13"}, {"score": "8"}], "players": [{"name": "x"}]},
                 {"map": "Lotus", "scores": [{"score": "9"}, {"score": "13"}], "players": [{"name": "x"}]}],
        "series_players": [{"name": "Venka", "country": "in", "team_tag": "RNTX",
                            "stats": {"rating2": "1.21", "acs": "244", "kast": "74%", "adr": "149", "kills": "37",
                                      "deaths": "30", "first_kills": "6", "first_deaths": "4"}}]}


class Valo(unittest.TestCase):
    def test_players(self):
        p = valo.players(CARD)[0]
        self.assertEqual((p["team_name"], p["maps"], p["r"], p["kast"], p["k"], p["fk"], p["country"]),
                         ("Revenant XSpark", 2, 1.21, 74.0, 37, 6, "in"))


if __name__ == "__main__":
    unittest.main()
