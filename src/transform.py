"""Convert each source's raw response into rows with the common history columns.

A parser returns rows without the `date` column; the history builder adds the
run date from the raw file's folder name.
"""
import json
import math
from datetime import datetime
from zoneinfo import ZoneInfo

from .config import STOCKS

NY = ZoneInfo("America/New_York")


def _num(value):
    """Return a finite float, or None for missing / non-numeric / NaN values."""
    if isinstance(value, bool) or value is None:
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _ny_date(ts):
    return datetime.fromtimestamp(ts, NY).date().isoformat()


def compute_change(price, previous_close):
    """Move rule inputs: dollar change and percent change versus the previous close.

    daily_change_pct = (price - previous_close) / previous_close * 100
    Returns (None, None) when either value is missing or previous_close is 0.
    """
    if price is None or previous_close is None or previous_close == 0:
        return None, None
    change = price - previous_close
    return round(change, 4), round(change / previous_close * 100, 4)


def _previous_close(timestamps, closes, session_date):
    """The last daily close from a session before `session_date` (New York time)."""
    prev = None
    for ts, close in zip(timestamps or [], closes or []):
        c = _num(close)
        if c is not None and ts is not None and _ny_date(ts) < session_date:
            prev = c
    return prev


def parse_yahoo(raw: bytes) -> list:
    """Yahoo spark JSON -> one row per tracked ticker that has a price.

    Kept: regularMarketPrice, regularMarketVolume, day high/low, and the
    5-day daily closes (used only to find the previous session's close).
    Everything else in the response is ignored. Tickers we do not track are dropped.
    """
    data = json.loads(raw)
    results = (data.get("spark") or {}).get("result") or []
    rows = {}
    for entry in results:
        symbol = entry.get("symbol")
        if symbol not in STOCKS:
            continue
        responses = entry.get("response") or []
        if not responses:
            continue
        resp = responses[0]
        meta = resp.get("meta") or {}
        price = _num(meta.get("regularMarketPrice"))
        market_time = meta.get("regularMarketTime")
        if price is None or not isinstance(market_time, (int, float)):
            continue  # no usable price: the ticker is simply absent today
        session_date = _ny_date(market_time)
        quotes = ((resp.get("indicators") or {}).get("quote") or [{}])[0]
        prev = _previous_close(resp.get("timestamp"), quotes.get("close"), session_date)
        change, pct = compute_change(price, prev)
        volume = _num(meta.get("regularMarketVolume"))
        name, sector = STOCKS[symbol]
        rows[symbol] = {
            "item_id": symbol,
            "item": name,
            "source": "yahoo",
            "sector": sector,
            "price": round(price, 4),
            "previous_close": None if prev is None else round(prev, 4),
            "daily_change": change,
            "daily_change_pct": pct,
            "volume": None if volume is None else int(volume),
            "day_high": _round(_num(meta.get("regularMarketDayHigh"))),
            "day_low": _round(_num(meta.get("regularMarketDayLow"))),
            "session_date": session_date,
        }
    return [rows[k] for k in sorted(rows)]


def _round(v):
    return None if v is None else round(v, 4)


# source name -> parser; the history builder looks parsers up here.
PARSERS = {"yahoo": parse_yahoo}
