"""Market news: parse the RSS news sources and build data/news.json from the raw files.

News is not part of history.csv (headlines are not numeric daily values). Like the
history, news.json is rebuilt from the raw files alone: it uses the most recent
date that has a raw news file, so rerunning the build gives the same file.

Only the headline, a short summary (max 220 characters), the publisher, the
publish time and the link are kept; article text is never downloaded.
"""
import json
import re
import sys
import xml.etree.ElementTree as ET
from datetime import timezone
from email.utils import parsedate_to_datetime
from html import unescape
from pathlib import Path
from urllib.parse import urlparse

from .config import NEWS_PATH, RAW_DIR, STOCKS
from .fetch import load_raw

TOP_MARKET = 12   # market headlines kept
TOP_STOCK = 20    # tracked-stock headlines kept

# Words that tie a headline to a tracked stock. Matched case-sensitively on word
# boundaries, so "Apple" matches but "pineapple" does not. Short tickers that are
# also common words (V, MA, GS, COST) are matched by company name only.
ALIASES = {
    "AAPL": ["Apple", "AAPL"],
    "MSFT": ["Microsoft", "MSFT"],
    "NVDA": ["Nvidia", "NVIDIA", "NVDA"],
    "GOOGL": ["Alphabet", "Google", "GOOGL"],
    "AMZN": ["Amazon", "AMZN"],
    "JPM": ["JPMorgan", "JP Morgan", "JPM"],
    "BAC": ["Bank of America", "BofA"],
    "GS": ["Goldman Sachs", "Goldman"],
    "V": ["Visa"],
    "MA": ["Mastercard"],
    "WMT": ["Walmart", "WMT"],
    "COST": ["Costco"],
    "JNJ": ["Johnson & Johnson", "J&J", "JNJ"],
    "LLY": ["Eli Lilly", "Lilly", "LLY"],
    "XOM": ["Exxon", "ExxonMobil", "XOM"],
}
_PATTERNS = {t: re.compile(r"(?<![\w&])(" + "|".join(re.escape(a) for a in names) + r")(?![\w])") for t, names in ALIASES.items()}


def match_tickers(text: str) -> list:
    """Tracked tickers mentioned in `text`, in the fixed STOCKS order."""
    return [t for t in STOCKS if _PATTERNS[t].search(text or "")]


def _clean(text, limit=None):
    text = re.sub(r"<[^>]+>", " ", unescape(text or ""))
    text = re.sub(r"\s+", " ", text).strip()
    if limit and len(text) > limit:
        text = text[: limit - 1].rsplit(" ", 1)[0] + "…"
    return text


def _iso(pub):
    try:
        return parsedate_to_datetime(pub).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (TypeError, ValueError, IndexError):
        return None


def _publisher(link, feed_name):
    """Aggregator feeds (Yahoo) carry other outlets' stories: name the real site, e.g. 'cnn.com via Yahoo Finance'."""
    host = re.sub(r"^www\.", "", urlparse(link).hostname or "")
    if feed_name == "Yahoo Finance" and host and not host.endswith("yahoo.com"):
        return f"{host} via Yahoo Finance"
    return feed_name


def parse_rss(raw: bytes, publisher: str) -> list:
    """RSS 2.0 bytes -> list of headline dicts, in feed order. Raises on non-XML."""
    root = ET.fromstring(raw)
    items = []
    for i, it in enumerate(root.iter("item")):
        title = _clean(it.findtext("title"))
        link = (it.findtext("link") or "").strip()
        if not title or not link.startswith("http"):
            continue
        desc = it.find("description")
        # itertext() also covers feeds that embed unescaped HTML tags in the description
        summary = _clean("".join(desc.itertext()) if desc is not None else "", 220)
        items.append({
            "title": title,
            "link": link,
            "publisher": _publisher(link, publisher),
            "published": _iso(it.findtext("pubDate")),
            "summary": summary,
            "tickers": match_tickers(title + " " + summary),
            "rank": i + 1,  # position in the source feed (CNBC orders by editorial priority)
        })
    return items


def validate_rss(raw: bytes) -> int:
    n = len(parse_rss(raw, "check"))
    if n == 0:
        raise ValueError("feed held no headlines")
    return n


# source name -> (publisher label, role on the site)
NEWS_FEEDS = {
    "cnbc_news": ("CNBC", "market"),
    "yahoo_news": ("Yahoo Finance", "stocks"),
}


def _dedupe(items):
    seen, out = set(), []
    for it in items:
        key = re.sub(r"\W+", "", it["title"].lower())
        if key not in seen:
            seen.add(key)
            out.append(it)
    return out


def build_news(raw_dir: Path = RAW_DIR):
    """news.json content from the latest date that has any raw news file, or None."""
    raw_dir = Path(raw_dir)
    days = sorted((d for d in raw_dir.iterdir() if d.is_dir()), key=lambda d: d.name, reverse=True) if raw_dir.exists() else []
    for day in days:
        files = {name: day / f"{name}.xml.gz" for name in NEWS_FEEDS if (day / f"{name}.xml.gz").exists()}
        if not files:
            continue
        market, stocks = [], []
        for name, path in sorted(files.items()):
            publisher, role = NEWS_FEEDS[name]
            items = parse_rss(load_raw(path), publisher)
            (market if role == "market" else stocks).extend(items)
        # market: keep the feed's editorial order; stocks: only headlines naming a tracked stock, newest first
        market = _dedupe(market)[:TOP_MARKET]
        stocks = _dedupe([s for s in stocks if s["tickers"]])
        stocks.sort(key=lambda s: (s["published"] or "", s["title"]), reverse=True)
        return {"date": day.name, "sources": sorted(files), "market": market, "stocks": stocks[:TOP_STOCK]}
    return None


def write_news(news, path: Path = NEWS_PATH):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(news or {"date": None, "sources": [], "market": [], "stocks": []},
                                     indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def rebuild(raw_dir: Path = RAW_DIR, path: Path = NEWS_PATH):
    news = build_news(raw_dir)
    write_news(news, path)
    return news


if __name__ == "__main__":
    n = rebuild() or {}
    print(f"wrote {NEWS_PATH}: {len(n.get('market', []))} market and "
          f"{len(n.get('stocks', []))} stock headlines", file=sys.stderr)
