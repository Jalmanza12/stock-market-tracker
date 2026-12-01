"""Download raw data from each source and save it, gzip-compressed, exactly as returned.

Each source is a small dict in SOURCES: a name, the file format it returns,
a function that builds the request URL, and a validator. A source that raises
or fails validation writes no raw file; the failure is reported, never faked.
"""
import gzip
import json
import os
import urllib.request
from pathlib import Path

from .config import STOCKS

USER_AGENT = "Mozilla/5.0 (compatible; stock-market-tracker/1.0; course project)"
TIMEOUT = 30


def yahoo_url(tickers):
    """Yahoo Finance spark endpoint: one request returns every ticker we track."""
    return (
        "https://query1.finance.yahoo.com/v7/finance/spark"
        f"?symbols={','.join(tickers)}&range=5d&interval=1d"
    )


def validate_yahoo(raw: bytes) -> int:
    """Return how many tracked tickers have a usable price; raise if none do."""
    from .transform import parse_yahoo  # local import avoids a cycle

    rows = parse_yahoo(raw)
    if not rows:
        raise ValueError("response held no tracked tickers with a price")
    return len(rows)


def validate_news(raw: bytes) -> int:
    """Return how many headlines an RSS feed holds; raise if it is not valid RSS or empty."""
    from .news import validate_rss  # local import avoids a cycle

    return validate_rss(raw)


SOURCES = [
    # prices: converted into history.csv
    {"name": "yahoo", "format": "json", "url": yahoo_url, "validate": validate_yahoo},
    # news: converted into news.json (not part of history.csv)
    {"name": "cnbc_news", "format": "xml", "validate": validate_news,
     "url": lambda tickers: "https://www.cnbc.com/id/20910258/device/rss/rss.html"},  # CNBC Markets
    {"name": "yahoo_news", "format": "xml", "validate": validate_news,
     "url": lambda tickers: "https://feeds.finance.yahoo.com/rss/2.0/headline"
                            f"?s={','.join(tickers)}&region=US&lang=en-US"},
]


def download(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json, application/rss+xml, application/xml;q=0.9, */*;q=0.8"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        return resp.read()


def raw_path(raw_dir: Path, date: str, source: dict) -> Path:
    return Path(raw_dir) / date / f"{source['name']}.{source['format']}.gz"


def save_raw(path: Path, raw: bytes) -> None:
    """Write gzip bytes atomically so a crash never leaves a half-written file.

    mtime=0 keeps the gzip header free of timestamps, so the same response
    always produces the same file.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "wb") as fh:
        with gzip.GzipFile(fileobj=fh, mode="wb", mtime=0) as gz:
            gz.write(raw)
    os.replace(tmp, path)


def fetch_all(raw_dir: Path, date: str, sources=None, downloader=download) -> list:
    """Call every source; return one result dict per source: name, ok, count, error.

    A failure on a same-day rerun leaves any earlier successful file for that
    day in place, so a flaky second run never erases real data.
    """
    results = []
    for source in sources or SOURCES:
        result = {"name": source["name"], "ok": False, "count": 0, "error": None}
        try:
            raw = downloader(source["url"](list(STOCKS)))
            result["count"] = source["validate"](raw)
            save_raw(raw_path(raw_dir, date, source), raw)
            result["ok"] = True
        except Exception as exc:  # any failure is recorded, never fatal
            result["error"] = f"{type(exc).__name__}: {exc}"[:300]
        results.append(result)
    return results


def load_raw(path: Path) -> bytes:
    with gzip.open(path, "rb") as fh:
        return fh.read()


if __name__ == "__main__":  # quick manual check
    print(json.dumps(fetch_all(Path("/tmp/raw-check"), "check"), indent=2))
