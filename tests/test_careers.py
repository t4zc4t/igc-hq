import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "pipeline"))
import careers  # noqa: E402

ROW = """<table><tr class="table2__row--body"><td data-nowrap="">2020-08-09</td><td><span class="placement-text">2nd</span></td>
<td><a href="/x">S-Tier</a></td><td data-sort-value="PUBG Mobile World League 2020: East"><span><a href="/y"><img alt=""></a></span></td>
<td data-sort-value="PUBG Mobile World League 2020: East"><a href="/y">PUBG Mobile World League 2020: East</a></td>
<td data-sort-value="Orange Rock"><div class="block-team"><span class="name"><a href="/z" title="Orange Rock">OR</a></span></div></td>
<td data-align="right">$55,000</td></tr>
<tr class="table2__row--body"><td>2026-11-29</td><td>1st</td><td><a>B-Tier</a></td><td><a><img alt=""></a></td>
<td data-sort-value="Some Cup"><a>Some Cup</a></td><td data-sort-value="RNTX"><div class="block-team"><span class="name"><a title="RNTX">RNTX</a></span></div></td>
<td>3 : 1</td><td>KRN</td><td>-</td></tr></table>"""


class Careers(unittest.TestCase):
    def test_rows(self):
        rows = careers.parse(ROW)
        self.assertEqual(rows[0], ["2020-08-09", "2nd", "S-Tier", "PUBG Mobile World League 2020: East", "Orange Rock", 55000])
        self.assertEqual(rows[1], ["2026-11-29", "1st", "B-Tier", "Some Cup", "RNTX", 0])


if __name__ == "__main__":
    unittest.main()
