"""Conversion of the Yahoo source into the common history columns, and the move rule."""
from pathlib import Path

import pytest

from src.config import HISTORY_COLUMNS, STOCKS
from src.fetch import load_raw
from src.transform import compute_change, parse_yahoo
from tests.helpers import TS_NOV30, spark, ticker

FIXTURE = Path(__file__).parent / "fixtures" / "yahoo_spark.json.gz"


def test_real_response_converts_all_15_stocks_to_common_columns():
    rows = parse_yahoo(load_raw(FIXTURE))
    assert [r["item_id"] for r in rows] == sorted(STOCKS)
    for r in rows:
        assert set(r) == set(HISTORY_COLUMNS) - {"date"}
        assert r["source"] == "yahoo"
        assert r["item"] == STOCKS[r["item_id"]][0]
        assert r["sector"] == STOCKS[r["item_id"]][1]
        assert r["price"] > 0 and r["previous_close"] > 0
        assert isinstance(r["volume"], int)


def test_real_response_matches_known_values():
    aapl = {r["item_id"]: r for r in parse_yahoo(load_raw(FIXTURE))}["AAPL"]
    assert aapl["price"] == 351.19
    assert aapl["previous_close"] == 354.0
    assert aapl["daily_change"] == -2.81
    assert aapl["daily_change_pct"] == pytest.approx(-0.7938, abs=1e-4)
    assert aapl["session_date"] == "2026-12-01"


def test_untracked_tickers_are_dropped():
    rows = parse_yahoo(spark(ticker("AAPL", 110, 100), ticker("TSLA", 50, 40)))
    assert [r["item_id"] for r in rows] == ["AAPL"]


def test_missing_price_drops_the_ticker():
    rows = parse_yahoo(spark(ticker("AAPL", None, 100), ticker("MSFT", 200, 100)))
    assert [r["item_id"] for r in rows] == ["MSFT"]


def test_missing_values_stay_empty_not_invented():
    t = ticker("AAPL", 110, None, volume=None)
    row = parse_yahoo(spark(t))[0]
    assert row["previous_close"] is None
    assert row["daily_change"] is None and row["daily_change_pct"] is None
    assert row["volume"] is None and row["day_high"] is None


def test_previous_close_comes_from_an_earlier_session():
    # The price belongs to Nov 30's session, so Nov 30's close is not "previous".
    t = ticker("AAPL", 100, 95, market_time=TS_NOV30)
    row = parse_yahoo(spark(t))[0]
    assert row["session_date"] == "2026-11-30"
    assert row["previous_close"] is None


def test_garbage_and_empty_responses():
    assert parse_yahoo(b'{"spark": {"result": null}}') == []
    with pytest.raises(ValueError):
        parse_yahoo(b"<html>not json</html>")


@pytest.mark.parametrize("price,prev,change,pct", [
    (110, 100, 10, 10.0),
    (90, 100, -10, -10.0),
    (100, 100, 0, 0.0),
    (351.19, 354.0, -2.81, -0.7938),
])
def test_compute_change(price, prev, change, pct):
    c, p = compute_change(price, prev)
    assert c == pytest.approx(change, abs=1e-4)
    assert p == pytest.approx(pct, abs=1e-4)


@pytest.mark.parametrize("price,prev", [(None, 100), (100, None), (100, 0)])
def test_compute_change_undefined(price, prev):
    assert compute_change(price, prev) == (None, None)
