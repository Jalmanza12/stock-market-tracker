"""The Trends page's numbers (site/analytics.js, run in Node) must match an independent
Python computation from the same history.csv."""
import csv
import json
import random
import shutil
import subprocess
from pathlib import Path

import pytest

from src.config import HISTORY_PATH, STOCKS
from src.trends import per_stock, read_history, sector_performance

ROOT = Path(__file__).resolve().parent.parent
node = shutil.which("node")
pytestmark = pytest.mark.skipif(node is None, reason="node is not installed")


def js(path):
    out = subprocess.run([node, str(ROOT / "scripts" / "trends_from_js.js"), str(path)],
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def close(a, b):
    return (a is None and b is None) or (a is not None and b is not None and a == pytest.approx(b, abs=1e-9))


def make_history(path):
    """A multi-day history with a weekend repeat and a missing value, for the comparison."""
    random.seed(3)
    cols = ["date", "item_id", "item", "source", "sector", "price", "previous_close", "daily_change",
            "daily_change_pct", "volume", "day_high", "day_low", "session_date"]
    days = [("2026-11-26", "2026-11-26"), ("2026-11-27", "2026-11-27"), ("2026-11-28", "2026-11-27"),
            ("2026-11-30", "2026-11-30"), ("2026-12-01", "2026-12-01")]
    rows = []
    for t, (name, sector) in STOCKS.items():
        price = random.uniform(50, 900)
        for d, s in days:
            if d == s:
                prev, price = price, round(price * (1 + random.gauss(0, 0.02)), 2)
            pct = (price - prev) / prev * 100
            missing = t == "XOM" and d == "2026-11-30"
            rows.append([d, t, name, "yahoo", sector, price, round(prev, 2), round(price - prev, 4),
                         "" if missing else round(pct, 4), "" if missing else random.randint(10**6, 10**8),
                         "", "", s])
    rows.sort(key=lambda r: (r[0], r[1]))
    with open(path, "w", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(cols)
        w.writerows(rows)


def compare(path):
    py = per_stock(read_history(path))
    out = js(path)
    assert {s["item_id"] for s in out["stocks"]} == set(py)
    for s in out["stocks"]:
        p = py[s["item_id"]]
        for key in ["sessions", "cum_return", "mean_pct", "median_pct", "volatility", "since_first",
                    "up_days", "down_days", "avg_volume", "biggest"]:
            assert close(s[key], p[key]), (s["item_id"], key, s[key], p[key])
    sectors = sector_performance(py)
    assert {x["sector"]: x["avg_return"] for x in out["sectors"]} == pytest.approx(sectors)


def test_trends_match_python_on_multi_day_history(tmp_path):
    path = tmp_path / "history.csv"
    make_history(path)
    compare(path)
    # the weekend run (11-28) repeats Friday's session and must not be counted twice
    assert next(s for s in js(path)["stocks"] if s["item_id"] == "AAPL")["sessions"] == 4


@pytest.mark.skipif(not HISTORY_PATH.exists(), reason="no history yet")
def test_trends_match_python_on_the_real_history():
    compare(HISTORY_PATH)
