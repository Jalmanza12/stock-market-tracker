"""News sources: RSS parsing, ticker matching, news.json built from raw files, and isolation from history."""
from datetime import datetime, timezone

import pytest

from src.fetch import save_raw
from src.history import build_rows
from src.issues import build_body
from src.news import build_news, match_tickers, parse_rss, rebuild
from src.pipeline import run
from tests.helpers import spark, ticker


def rss(*items):
    body = "".join(
        f"<item><title>{t}</title><link>{link}</link><description>{d}</description><pubDate>{p}</pubDate></item>"
        for t, link, d, p in items)
    return f'<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>{body}</channel></rss>'.encode()


MARKET = rss(
    ("Stocks rally as Fed signals a pause", "https://example.com/a", "Indexes rose &amp; yields fell.", "Tue, 01 Dec 2026 20:00:00 GMT"),
    ("Oil slides on supply news", "https://example.com/b", "<p>Crude fell 2%.</p>", "Tue, 01 Dec 2026 18:00:00 GMT"),
)
STOCKS = rss(
    ("Nvidia and Microsoft lead tech higher", "https://example.com/c", "", "Tue, 01 Dec 2026 21:00:00 +0000"),
    ("Pineapple prices hit a record", "https://example.com/d", "Nothing to do with Apple stock? No: Apple is named.", "Tue, 01 Dec 2026 19:00:00 +0000"),
    ("Weather turns cold", "https://example.com/e", "No company here.", "Tue, 01 Dec 2026 22:00:00 +0000"),
)


def test_parse_rss_keeps_headline_fields_only():
    items = parse_rss(MARKET, "CNBC")
    assert [i["title"] for i in items] == ["Stocks rally as Fed signals a pause", "Oil slides on supply news"]
    first = items[0]
    assert set(first) == {"title", "link", "publisher", "published", "summary", "tickers", "rank"}
    assert first["published"] == "2026-12-01T20:00:00Z"
    assert first["summary"] == "Indexes rose & yields fell."   # entities decoded
    assert items[1]["summary"] == "Crude fell 2%."               # HTML stripped
    assert first["rank"] == 1 and first["publisher"] == "CNBC"


def test_aggregated_stories_name_the_real_outlet():
    items = parse_rss(rss(("A", "https://www.cnn.com/x", "", ""), ("B", "https://finance.yahoo.com/y", "", "")), "Yahoo Finance")
    assert [i["publisher"] for i in items] == ["cnn.com via Yahoo Finance", "Yahoo Finance"]
    assert parse_rss(rss(("C", "https://www.cnbc.com/z", "", "")), "CNBC")[0]["publisher"] == "CNBC"


def test_parse_rss_rejects_non_xml():
    with pytest.raises(Exception):
        parse_rss(b"<html><body>blocked", "x")


@pytest.mark.parametrize("text,expected", [
    ("Nvidia and Microsoft lead tech higher", ["MSFT", "NVDA"]),
    ("Pineapple prices hit a record", []),
    ("Apple hits a record", ["AAPL"]),
    ("JPMorgan, Goldman Sachs and Bank of America report", ["JPM", "BAC", "GS"]),
    ("Visa and Mastercard settle", ["V", "MA"]),
    ("Costs rise at the margin", []),          # 'COST' is matched by 'Costco' only
    ("Eli Lilly weight-loss drug", ["LLY"]),
])
def test_match_tickers(text, expected):
    assert match_tickers(text) == expected


def test_build_news_uses_latest_day_and_filters_stock_headlines(tmp_path):
    raw = tmp_path / "raw"
    save_raw(raw / "2026-11-30" / "cnbc_news.xml.gz", rss(("Old story", "https://example.com/old", "", "Mon, 30 Nov 2026 20:00:00 GMT")))
    save_raw(raw / "2026-12-01" / "cnbc_news.xml.gz", MARKET)
    save_raw(raw / "2026-12-01" / "yahoo_news.xml.gz", STOCKS)
    news = build_news(raw)
    assert news["date"] == "2026-12-01"
    assert news["sources"] == ["cnbc_news", "yahoo_news"]
    assert [m["title"] for m in news["market"]] == ["Stocks rally as Fed signals a pause", "Oil slides on supply news"]
    # only headlines that name a tracked stock, newest first
    assert [s["title"] for s in news["stocks"]] == ["Nvidia and Microsoft lead tech higher", "Pineapple prices hit a record"]
    assert news["stocks"][1]["tickers"] == ["AAPL"]


def test_news_rebuild_is_reproducible(tmp_path):
    raw = tmp_path / "raw"
    save_raw(raw / "2026-12-01" / "cnbc_news.xml.gz", MARKET)
    out = tmp_path / "news.json"
    rebuild(raw, out)
    first = out.read_bytes()
    out.unlink()
    rebuild(raw, out)
    assert out.read_bytes() == first


def test_no_news_files_gives_empty_news(tmp_path):
    out = tmp_path / "news.json"
    assert rebuild(tmp_path / "raw", out) is None
    assert out.read_text().strip().startswith("{") and '"market": []' in out.read_text()


def test_news_files_do_not_change_history(tmp_path):
    raw = tmp_path / "raw"
    save_raw(raw / "2026-12-01" / "yahoo.json.gz", spark(ticker("AAPL", 100, 99)))
    before = build_rows(raw)
    save_raw(raw / "2026-12-01" / "cnbc_news.xml.gz", MARKET)
    save_raw(raw / "2026-12-01" / "yahoo_news.xml.gz", STOCKS)
    assert build_rows(raw) == before


def test_pipeline_records_news_sources_and_survives_a_failed_feed(tmp_path):
    def downloader(url):
        if "spark" in url:
            return spark(ticker("NVDA", 105, 100), ticker("MSFT", 190, 200))
        if "cnbc" in url:
            raise OSError("HTTP Error 503")
        return STOCKS

    p = {"raw_dir": tmp_path / "raw", "history_path": tmp_path / "h.csv",
         "status_path": tmp_path / "s.json", "news_path": tmp_path / "news.json"}
    status = run(**p, now=datetime(2026, 12, 1, 22, 0, tzinfo=timezone.utc), downloader=downloader)
    assert [(s["name"], s["ok"], s["count"]) for s in status["sources"]] == [
        ("yahoo", True, 2), ("cnbc_news", False, 0), ("yahoo_news", True, 3)]
    assert not (tmp_path / "raw" / "2026-12-01" / "cnbc_news.xml.gz").exists()
    assert status["items"] == 2  # news never adds history items


def test_issue_lists_headlines_and_mover_news():
    cur = {"NVDA": {"item_id": "NVDA", "item": "NVIDIA", "sector": "Technology", "price": 105.0, "previous_close": 100.0,
                    "daily_change": 5.0, "daily_change_pct": 5.0}}
    status = {"run_time": "t", "days_with_success": 1, "first_run_date": "d",
              "sources": [{"name": "yahoo", "ok": True, "count": 1, "error": None}]}
    news = {"market": parse_rss(MARKET, "CNBC"), "stocks": parse_rss(STOCKS, "Yahoo Finance")}
    body = build_body(status, cur, {}, [], [], news)
    assert "### Market headlines" in body and "[Stocks rally as Fed signals a pause](https://example.com/a) — CNBC" in body
    assert "**NVDA**: [Nvidia and Microsoft lead tech higher]" in body
