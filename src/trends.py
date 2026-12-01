"""Reference implementation of the Trends page's numbers, in Python.

The site computes these in the browser (site/analytics.js). This module computes
them independently from data/history.csv so tests can check the two agree.
Run `python -m src.trends` to print the per-stock figures.
"""
import csv
import json
import statistics
from collections import defaultdict

from .config import HISTORY_PATH

NUMERIC = {"price", "previous_close", "daily_change", "daily_change_pct", "volume", "day_high", "day_low"}


def read_history(path=HISTORY_PATH):
    with open(path, newline="") as fh:
        return [{k: (None if v == "" else float(v)) if k in NUMERIC else v for k, v in r.items()}
                for r in csv.DictReader(fh)]


def sessions(rows):
    """One row per stock per trading session: the first run that saw each session_date."""
    seen, out = set(), []
    for r in sorted(rows, key=lambda r: (r["item_id"], r["date"])):
        key = (r["item_id"], r["session_date"] or r["date"])
        if key not in seen:
            seen.add(key)
            out.append(r)
    return out


def per_stock(rows):
    by_all, by_sess = defaultdict(list), defaultdict(list)
    for r in sorted(rows, key=lambda r: r["date"]):
        by_all[r["item_id"]].append(r)
    for r in sessions(rows):
        by_sess[r["item_id"]].append(r)
    out = {}
    for item, rs in by_all.items():
        pcts = [r["daily_change_pct"] for r in by_sess[item] if r["daily_change_pct"] is not None]
        vols = [r["volume"] for r in by_sess[item] if r["volume"] is not None]
        priced = [r for r in rs if r["price"] is not None]
        cum = None
        if pcts:
            prod = 1.0
            for p in pcts:
                prod *= 1 + p / 100
            cum = (prod - 1) * 100
        first, last = (priced[0], priced[-1]) if priced else (None, None)
        out[item] = {
            "sector": rs[0]["sector"],
            "sessions": len(by_sess[item]),
            "cum_return": cum,
            "mean_pct": statistics.fmean(pcts) if pcts else None,
            "median_pct": statistics.median(pcts) if pcts else None,
            "volatility": statistics.stdev(pcts) if len(pcts) >= 2 else None,  # sample std dev
            "since_first": (last["price"] - first["price"]) / first["price"] * 100 if first and first["price"] else None,
            "up_days": sum(p > 0 for p in pcts),
            "down_days": sum(p < 0 for p in pcts),
            "avg_volume": statistics.fmean(vols) if vols else None,
            "biggest": max(pcts, key=abs) if pcts else None,
        }
    return out


def sector_performance(stocks):
    groups = defaultdict(list)
    for s in stocks.values():
        if s["cum_return"] is not None:
            groups[s["sector"]].append(s["cum_return"])
    return {k: statistics.fmean(v) for k, v in groups.items()}


if __name__ == "__main__":
    rows = read_history()
    stocks = per_stock(rows)
    print(json.dumps({"stocks": stocks, "sectors": sector_performance(stocks)}, indent=2))
