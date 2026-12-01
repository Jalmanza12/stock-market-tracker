"""End-to-end pipeline runs with a fake downloader: same-day reruns, failures, status, issue body."""
import csv
import json
from datetime import datetime, timezone

from src.fetch import SOURCES
from src.issues import build_body, rank_movers
from src.pipeline import run
from tests.helpers import spark, ticker

DAY1 = datetime(2026, 12, 1, 22, 0, tzinfo=timezone.utc)
DAY1_LATER = datetime(2026, 12, 1, 23, 30, tzinfo=timezone.utc)
DAY2 = datetime(2026, 12, 2, 22, 0, tzinfo=timezone.utc)
PRICE_ONLY = [SOURCES[0]]


def paths(tmp_path):
    return {"raw_dir": tmp_path / "raw", "history_path": tmp_path / "h.csv", "status_path": tmp_path / "s.json",
            "news_path": tmp_path / "news.json"}


def returns(payload):
    return lambda url: payload


def fails(url):
    raise OSError("HTTP Error 429: Too Many Requests")


def rows(p):
    with open(p["history_path"], newline="") as fh:
        return list(csv.DictReader(fh))


def test_same_day_rerun_replaces_and_does_not_duplicate(tmp_path):
    p = paths(tmp_path)
    run(**p, sources=PRICE_ONLY, now=DAY1, downloader=returns(spark(ticker("AAPL", 100, 99), ticker("MSFT", 200, 190))))
    run(**p, sources=PRICE_ONLY, now=DAY1_LATER, downloader=returns(spark(ticker("AAPL", 101, 99), ticker("MSFT", 201, 190))))
    r = rows(p)
    assert len(r) == 2  # still one row per item for the day
    assert {x["item_id"]: x["price"] for x in r} == {"AAPL": "101.0", "MSFT": "201.0"}
    status = json.loads(p["status_path"].read_text())
    assert status["days_with_success"] == 1
    assert status["run_time"] == "2026-12-01T23:30:00Z"
    assert len(list((tmp_path / "raw" / "2026-12-01").glob("*.gz"))) == 1


def test_failed_source_writes_no_raw_file_and_run_completes(tmp_path):
    p = paths(tmp_path)
    status = run(**p, now=DAY1, downloader=fails)
    assert [s["name"] for s in status["sources"]] == ["yahoo", "cnbc_news", "yahoo_news"]
    assert status["sources"][0] == {"name": "yahoo", "ok": False, "count": 0,
                                    "error": "OSError: HTTP Error 429: Too Many Requests"}
    assert not any(s["ok"] for s in status["sources"])
    assert not (tmp_path / "raw" / "2026-12-01").exists()
    assert status["items"] == 0 and status["days_with_success"] == 0
    assert p["history_path"].exists()


def test_failed_rerun_keeps_the_earlier_success(tmp_path):
    p = paths(tmp_path)
    run(**p, sources=PRICE_ONLY, now=DAY1, downloader=returns(spark(ticker("AAPL", 100, 99))))
    status = run(**p, sources=PRICE_ONLY, now=DAY1_LATER, downloader=fails)
    assert len(rows(p)) == 1
    assert status["sources"][0]["ok"] is False
    assert status["days_with_success"] == 1


def test_invalid_response_counts_as_failure(tmp_path):
    p = paths(tmp_path)
    status = run(**p, sources=PRICE_ONLY, now=DAY1, downloader=returns(b"<html>blocked</html>"))
    assert status["sources"][0]["ok"] is False
    assert not (tmp_path / "raw" / "2026-12-01").exists()


def test_one_failing_source_does_not_stop_the_others(tmp_path):
    p = paths(tmp_path)
    broken = {"name": "broken", "format": "json", "url": lambda t: "x",
              "validate": lambda raw: (_ for _ in ()).throw(ValueError("bad"))}
    good = spark(ticker("AAPL", 100, 99))
    status = run(**p, now=DAY1, sources=[broken, SOURCES[0]], downloader=returns(good))
    assert [(s["name"], s["ok"]) for s in status["sources"]] == [("broken", False), ("yahoo", True)]
    assert status["items"] == 1


def test_status_counts_new_and_gone_items(tmp_path):
    p = paths(tmp_path)
    run(**p, sources=PRICE_ONLY, now=DAY1, downloader=returns(spark(ticker("AAPL", 100, 99), ticker("MSFT", 200, 190))))
    status = run(**p, sources=PRICE_ONLY, now=DAY2, downloader=returns(spark(ticker("AAPL", 101, 100), ticker("XOM", 50, 49))))
    assert status["run_time"] == "2026-12-02T22:00:00Z"
    assert status["first_run_date"] == "2026-12-01"
    assert status["days_with_success"] == 2
    assert status["items"] == 2
    assert status["new_today"] == ["XOM"]
    assert status["gone_today"] == ["MSFT"]
    assert status["sources"][0] == {"name": "yahoo", "ok": True, "count": 2, "error": None}
    assert set(status) >= {"run_time", "first_run_date", "days_with_success", "items",
                           "new_today", "gone_today", "sources"}


def test_first_day_has_nothing_new_or_gone(tmp_path):
    status = run(**paths(tmp_path), sources=PRICE_ONLY, now=DAY1, downloader=returns(spark(ticker("AAPL", 100, 99))))
    assert status["new_today"] == [] and status["gone_today"] == []


def _row(t, pct, price=100.0):
    return {"item_id": t, "item": t, "sector": "S", "price": price, "previous_close": 100.0,
            "daily_change": pct, "daily_change_pct": pct}


def test_move_rule_ranks_by_absolute_percent():
    day = {t: _row(t, pct) for t, pct in [("A", 1.0), ("B", -3.0), ("C", 2.0), ("D", None), ("E", -0.5),
                                          ("F", 0.1), ("G", 2.0)]}
    assert [r["item_id"] for r in rank_movers(day, 5)] == ["B", "C", "G", "A", "E"]


def test_issue_body_lists_movers_old_new_and_changes():
    cur = {"AAPL": _row("AAPL", -3.0, 97.0), "XOM": _row("XOM", 1.0, 101.0)}
    prev = {"AAPL": _row("AAPL", 0.0, 100.0), "MSFT": _row("MSFT", 0.0, 50.0)}
    status = {"run_time": "2026-12-02T22:00:00Z", "days_with_success": 2, "first_run_date": "2026-12-01",
              "sources": [{"name": "yahoo", "ok": True, "count": 2, "error": None}]}
    body = build_body(status, cur, prev, ["XOM"], ["MSFT"])
    assert "| 1 | AAPL |" in body and "$100.00 | $97.00 |" in body and "-3.00%" in body
    assert "**Biggest gain:** XOM" in body and "**Biggest loss:** AAPL" in body
    assert "XOM (new price $101.00)" in body and "MSFT (last price $50.00)" in body


def test_issue_body_on_a_quiet_day():
    status = {"run_time": "t", "days_with_success": 1, "first_run_date": "d",
              "sources": [{"name": "yahoo", "ok": False, "count": 0, "error": "boom"}]}
    body = build_body(status, {}, {}, [], [])
    assert "No stock had a computable move" in body and "0 succeeded, 1 failed" in body
