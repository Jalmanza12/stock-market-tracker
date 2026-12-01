"""Builders for small, hand-made Yahoo spark responses used across the tests."""
import json
from datetime import datetime, timezone

# 2026-11-30 and 2026-12-01 at 16:00 New York (21:00 UTC)
TS_NOV30 = int(datetime(2026, 11, 30, 21, 0, tzinfo=timezone.utc).timestamp())
TS_DEC01 = int(datetime(2026, 12, 1, 21, 0, tzinfo=timezone.utc).timestamp())


def ticker(symbol, price, prev_close, volume=1000, market_time=TS_DEC01, high=None, low=None):
    return {
        "symbol": symbol,
        "response": [{
            "meta": {
                "symbol": symbol,
                "regularMarketPrice": price,
                "regularMarketTime": market_time,
                "regularMarketVolume": volume,
                "regularMarketDayHigh": high,
                "regularMarketDayLow": low,
            },
            "timestamp": [TS_NOV30, TS_DEC01],
            "indicators": {"quote": [{"close": [prev_close, price]}]},
        }],
    }


def spark(*tickers):
    return json.dumps({"spark": {"result": list(tickers), "error": None}}).encode()
