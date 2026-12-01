"""Daily pipeline: fetch -> rebuild history and news from raw -> status -> issue.

Run from the repository root:
    python -m src.pipeline            # fetch, build, write status (no issue)
    python -m src.pipeline --issue    # also open/update the daily GitHub Issue

Committing is done by the GitHub Actions workflow after this script finishes.
"""
import argparse
import sys
from datetime import datetime, timezone

from . import config
from .fetch import fetch_all
from .history import rebuild
from .news import rebuild as rebuild_news
from .issues import build_body, publish
from .status import build_status, compare_days, write_status


def run(raw_dir=config.RAW_DIR, history_path=config.HISTORY_PATH, status_path=config.STATUS_PATH, news_path=config.NEWS_PATH,
        now=None, sources=None, downloader=None, issue=False):
    now = now or datetime.now(timezone.utc)
    today = now.strftime("%Y-%m-%d")  # every run uses the UTC date of the moment it runs
    run_time = now.strftime("%Y-%m-%dT%H:%M:%SZ")

    kwargs = {"sources": sources}
    if downloader:
        kwargs["downloader"] = downloader
    results = fetch_all(raw_dir, today, **kwargs)
    for r in results:
        print(f"source {r['name']}: {'ok' if r['ok'] else 'FAILED'} count={r['count']} {r['error'] or ''}")

    rows = rebuild(raw_dir, history_path)
    news = rebuild_news(raw_dir, news_path)
    status = build_status(rows, results, raw_dir, run_time, today)
    write_status(status, status_path)
    print(f"history rows={len(rows)} items today={status['items']} days={status['days_with_success']}")

    if issue:
        cur, prev, new, gone = compare_days(rows, today)
        body = build_body(status, cur, prev, new, gone, news)
        try:
            num = publish(today, body)
            print(f"issue #{num} updated")
        except Exception as exc:  # the data commit must still happen if GitHub's API hiccups
            print(f"issue publish failed: {exc}", file=sys.stderr)
    return status


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--issue", action="store_true", help="open/update the daily GitHub Issue")
    run(issue=parser.parse_args().issue)


if __name__ == "__main__":
    main()
