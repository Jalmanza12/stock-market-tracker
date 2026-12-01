# Stock Market Tracker

[![Tests](https://github.com/Jalmanza12/stock-market-tracker/actions/workflows/tests.yml/badge.svg)](https://github.com/Jalmanza12/stock-market-tracker/actions/workflows/tests.yml)
[![Daily pipeline](https://github.com/Jalmanza12/stock-market-tracker/actions/workflows/daily.yml/badge.svg)](https://github.com/Jalmanza12/stock-market-tracker/actions/workflows/daily.yml)

A daily tracker for 15 large U.S. stocks. Every day, on its own, a GitHub Actions
pipeline downloads the latest quotes and the day's market headlines, saves the
raw responses, rebuilds a one-row-per-stock-per-day history from the raw files,
opens a GitHub Issue listing the biggest moves, and publishes a three-page website.

- **Repository:** https://github.com/Jalmanza12/stock-market-tracker
- **Live site:** https://jalmanza12.github.io/stock-market-tracker/

## Contents

- [What is tracked](#what-is-tracked)
- [Data sources](#data-sources)
- [History file](#history-file-datahistorycsv)
- [Status file](#status-file-datastatusjson)
- [News file](#news-file-datanewsjson)
- [Move rule](#move-rule)
- [How the pipeline works](#how-the-pipeline-works)
- [Website](#website)
- [Trends calculations](#trends-calculations)
- [Running locally](#running-locally)
- [GitHub Actions, secrets and Pages](#github-actions-secrets-and-pages)
- [Files](#files)

## What is tracked

Fifteen fixed stocks across five sectors. The ticker is the stable `item_id`, so
the same stock lines up from one day to the next. The list never changes based
on rankings or popularity. It is defined once in `src/config.py`.

| Sector | Ticker (`item_id`) | Company (`item`) |
|---|---|---|
| Technology | AAPL, MSFT, NVDA, GOOGL, AMZN | Apple, Microsoft, NVIDIA, Alphabet, Amazon |
| Financial | JPM, BAC, GS, V, MA | JPMorgan Chase, Bank of America, Goldman Sachs, Visa, Mastercard |
| Consumer | WMT, COST | Walmart, Costco |
| Healthcare | JNJ, LLY | Johnson & Johnson, Eli Lilly |
| Energy | XOM | Exxon Mobil |

**Why these:** they are among the most widely held and heavily traded U.S.
stocks, so the source reports them every trading day. They also cover five
sectors, so the sector comparison on the Trends page is meaningful: high-growth
tech next to banks, payment networks, defensive retail and healthcare, and an
energy stock that moves with oil.

## Data sources

| Source | Format | Saved as | Used for | Auth |
|---|---|---|---|---|
| `yahoo`: Yahoo Finance spark quotes | JSON | `data/raw/<date>/yahoo.json.gz` | `history.csv` | none |
| `cnbc_news`: CNBC Markets RSS, `https://www.cnbc.com/id/20910258/device/rss/rss.html` | RSS (XML) | `data/raw/<date>/cnbc_news.xml.gz` | `news.json`, market headlines | none |
| `yahoo_news`: Yahoo Finance headlines RSS, `https://feeds.finance.yahoo.com/rss/2.0/headline?s=<15 tickers>&region=US&lang=en-US` | RSS (XML) | `data/raw/<date>/yahoo_news.xml.gz` | `news.json`, headlines on tracked stocks | none |

All three are fetched, validated and recorded in `status.json` the same way. Any
one can fail without stopping the run. Only the price source feeds
`history.csv`. The news sources feed `news.json` (see below), because headlines
are not numeric daily values.

### Price source: Yahoo Finance

| | |
|---|---|
| **Name** | Yahoo Finance "spark" quote endpoint |
| **URL** | `https://query1.finance.yahoo.com/v7/finance/spark?symbols=AAPL,MSFT,…&range=5d&interval=1d` |
| **Format** | JSON |
| **Saved as** | `data/raw/<date>/yahoo.json.gz` (the exact response, gzip-compressed) |
| **Authentication** | None: no login, no API key, no repository secret |
| **Requests per run** | One. All 15 tickers are requested in a single call. |

**What is retrieved:** the pipeline requests only the 15 tracked tickers. For each
one, the response holds a `meta` block (latest regular-session price, time of
that price, volume, day high/low, 52-week range, names, exchange data) and the
last five daily closes.

**What is kept in `history.csv`:**
- from `meta`: `regularMarketPrice` → `price`, `regularMarketVolume` → `volume`,
  `regularMarketDayHigh` / `regularMarketDayLow` → `day_high` / `day_low`, and
  `regularMarketTime` (converted to the New York date) → `session_date`.
- from the daily closes: only the close of the session *before* `session_date`,
  which becomes `previous_close`.

Everything else in the response (52-week range, exchange metadata, older
closes) stays in the raw file but is ignored. Any ticker not in the tracked list
would be dropped.

**Why it satisfies the assignment:**
- It reports all 15 stocks every trading day, with several numeric values per stock.
- It works from a GitHub-hosted runner with no login. This was confirmed by the
  first scheduled-style run on 2026-12-01, which returned 15/15.
- The response is small (about 2.5 KB compressed).

It is an unofficial endpoint, so it can rate-limit or change. The pipeline
treats any HTTP error, non-JSON reply, or response with no usable prices as a
failure: it records the failure and writes no raw file.

## History file: `data/history.csv`

One row per stock per day (UTC run date), sorted by `date` then `item_id`. A
value the source does not report is left empty, never filled with 0 or
carried forward.

| Column | Meaning | Unit / format |
|---|---|---|
| `date` | UTC date of the pipeline run that downloaded the row | `YYYY-MM-DD` |
| `item_id` | Ticker symbol (the stable key) | text |
| `item` | Company name | text |
| `source` | Source that produced the row (`yahoo`) | text |
| `sector` | Sector group, from `src/config.py` | text |
| `price` | Latest regular-session price | U.S. dollars |
| `previous_close` | Close of the trading session before `session_date` | U.S. dollars |
| `daily_change` | `price − previous_close` | U.S. dollars |
| `daily_change_pct` | `(price − previous_close) / previous_close × 100` | percent |
| `volume` | Shares traded in the latest regular session | shares |
| `day_high` | Highest price in the latest session | U.S. dollars |
| `day_low` | Lowest price in the latest session | U.S. dollars |
| `session_date` | New York date of the trading session the price belongs to | `YYYY-MM-DD` |

`session_date` matters on weekends and holidays. A Saturday run still gets
Friday's close, so its row repeats Friday's session. The Trends page uses
`session_date` so it never counts the same session's move twice.

### News sources

**What is kept from each RSS item:** the headline, the link, the publish time
(converted to UTC), the publisher, and the first 220 characters of the feed's
own summary, with HTML removed. Article text is never downloaded. The site
shows headlines and links back to the publisher.

## News file: `data/news.json`

Built by `src/news.py` from the raw news files alone, using the most recent
date that has any. Rebuilding it gives the same file.

| Key | Meaning |
|---|---|
| `date` | Run date of the raw news files used |
| `sources` | Which news sources had a raw file that day |
| `market` | Up to 12 market headlines from CNBC Markets, in the feed's own (editorial) order |
| `stocks` | Up to 20 headlines from Yahoo Finance that name a tracked stock, newest first |

Each headline has `title`, `link`, `publisher`, `published` (UTC, ISO 8601),
`summary`, `rank` (position in its feed) and `tickers`. `tickers` lists the
tracked stocks the headline or summary names, matched on company names and
tickers (for example "Nvidia" → NVDA, "J&J" → JNJ). Short tickers that are also
ordinary words (V, MA, GS, COST) are matched by company name only. "Most
important" means CNBC's own ranking for market news. For stock news, today's
top movers come first on the site and in the daily Issue.

## Status file: `data/status.json`

Describes the latest run.

| Key | Meaning |
|---|---|
| `run_time` | UTC time of the run, ISO 8601 (`2026-12-01T22:21:16Z`) |
| `run_date` | UTC date of the run |
| `first_run_date` | Date of the earliest raw file |
| `days_with_success` | Number of different dates that have a raw file |
| `items` | Number of stocks in the latest run |
| `new_today` | Tickers present today but not in the previous run |
| `gone_today` | Tickers present in the previous run but not today |
| `sources` | One entry per source: `name`, `ok` (true/false), `count` (stocks returned), `error` (message or null) |

## Move rule

A stock's **move** is the absolute daily percentage change:

```
daily_change_pct = (price − previous_close) / previous_close × 100
move             = abs(daily_change_pct)
```

The daily Issue lists the **top 5** stocks by `move`, ties broken by ticker.
For each one it shows the ticker, company, sector, the previous close (old value),
the latest price (new value), the dollar change and the percent change. It also
shows the stock's price in the previous pipeline run. The Issue also names the
biggest gain and biggest loss, and any stocks that appeared or disappeared since
the previous run, with their prices. Stocks with no `daily_change_pct` that day
are not ranked. On a trading day, the previous close and the previous run's
price are the same number.

## How the pipeline works

`python -m src.pipeline --issue` runs these steps:

1. **Fetch** (`src/fetch.py`): call every source in `SOURCES`. A successful,
   valid response is saved gzip-compressed and unchanged to
   `data/raw/<UTC date>/<source>.<format>.gz`. A failed source writes nothing,
   and its error is recorded; it never stops the run.
2. **Build history** (`src/history.py`): read **every** raw file, oldest first,
   convert each to rows with the common columns (`src/transform.py`), and write
   `data/history.csv` from scratch. The old history file is never read, so a
   rule change applies to the whole history, and the build is reproducible.
3. **News** (`src/news.py`): rebuild `data/news.json` from the latest raw news files.
4. **Status** (`src/status.py`): write `data/status.json`.
5. **Issue** (`src/issues.py`): open an Issue titled with the UTC date (for
   example `2026-12-01`) and close the previous day's Issue. This happens every
   day, even a day with no changes. The Issue also lists the top 5 market
   headlines and any headlines about that day's top movers.
6. **Commit**: the workflow commits `data/` (raw files, history, news, status).

**Same-day rerun:** a second run on the same UTC date overwrites that day's raw
file, rebuilds the history (still one row per stock for that day), and edits
that day's Issue instead of opening a new one. If the second run's source
*fails*, the earlier successful raw file for that day is kept rather than
deleted.

### Rebuilding the history from the raw files

```bash
rm data/history.csv
python -m src.history
git diff --stat data/history.csv   # no difference: the file is rebuilt byte for byte
```

## Website

Three pages share one navigation bar, stylesheet (`site/styles.css`), font
stack and color palette. They load `data/history.csv` and `data/status.json`
and compute everything in the browser (`site/common.js`).

- **Today** (`index.html`): time of the last run, the status of each source,
  counts (stocks tracked, days with a successful run, advancers/decliners), the
  biggest gain and loss, the top 5 movers, a **Market news** section (CNBC's top
  market headlines, and headlines on the tracked stocks with a filter for each
  stock), a chart of every stock's daily % change, and
  the latest values for every stock with their change since the previous run.
- **Browse** (`browse.html`): every stock's latest values with
  - a search box (ticker or company name)
  - filters on sector, daily move (gainers/losers) and minimum price, plus a
    "starred only" filter
  - sorting by every numeric column, up and down (click a header or use the
    Sort controls)
  - a ☆ star on each row that adds it to a shortlist saved in `localStorage`,
    which stays after a reload
- **Trends** (`trends.html`): an explorer chart of any numeric value over time,
  with checkboxes that pick which stocks are shown. Below it are five findings
  and a per-stock statistics table (see the next section).

**Installable / offline:** `site/manifest.json` and `site/service-worker.js`
make the site an installable app. The service worker is network-first: online,
each request goes to the network, so the data is fresh, and the response is
cached. Offline, the cached copy is served, so the site opens and shows the
last data it loaded, with an "offline" banner.

## Trends calculations

Every number is computed in the browser by `site/analytics.js` from
`history.csv`. Each section's heading states its finding, and both are written
from the data at load time, so the page changes as the history grows. A
**session** is one row per stock per distinct `session_date` (the first run that
saw it). This stops weekend runs from double-counting Friday's move.

| Section | Calculation |
|---|---|
| 1. Biggest single-day movers | For each stock, the session `daily_change_pct` with the largest absolute value; ranked by `abs()` |
| 2. Sector performance | Each stock's compounded return `(∏(1 + daily_change_pct/100) − 1) × 100` over its sessions; a sector's figure is the equal-weight mean of its stocks |
| 3. Volatility | Sample standard deviation of each stock's session `daily_change_pct`, `√(Σ(x − mean)² / (n − 1))`; needs ≥ 2 sessions |
| 4. Performance since first run | `(latest_price − first_price) / first_price × 100`, using the stock's price on the earliest and latest dates in history |
| 5. Market breadth | Per session, the count of stocks with `daily_change_pct` above 0 and below 0, and their mean |
| Statistics table | Per stock: sessions, mean and median daily %, best and worst day, up/down days, volatility, average volume, price range, change since first run |

`src/trends.py` computes the same figures independently in Python, and
`tests/test_trends.py` runs `site/analytics.js` in Node on the same file to
check that the two agree.

## Running locally

Requires Python 3.10+ (CI uses 3.12). Only `pytest` is needed. The pipeline
uses the standard library alone.

```bash
git clone https://github.com/Jalmanza12/stock-market-tracker.git
cd stock-market-tracker
python -m pip install -r requirements.txt

python -m src.pipeline           # fetch today's data, rebuild history, write status
python -m src.pipeline --issue   # same, plus open/update the daily Issue (needs gh + GH_TOKEN)
python -m src.history            # rebuild data/history.csv from data/raw/ only
python -m src.news               # rebuild data/news.json from data/raw/ only
python -m src.trends             # print the Trends figures computed in Python
python -m pytest -v              # run the tests (test_trends.py needs Node; it is skipped without it)

# view the site: copy the pages and the two data files together, then serve them
mkdir -p _site/data && cp -r site/. _site/ && cp data/history.csv data/status.json data/news.json _site/data/
python -m http.server 8000 --directory _site   # open http://localhost:8000
```

## GitHub Actions, secrets and Pages

| Workflow | When | What |
|---|---|---|
| `tests.yml` | every push and pull request | installs `requirements.txt`, runs `pytest` (the badge at the top) |
| `daily.yml` | daily at 21:37 UTC, backup at 22:47 UTC, or by hand | runs the pipeline with `--issue`, commits `data/`, then calls `pages.yml` |
| `pages.yml` | after the daily run, on pushes that touch `site/`, or by hand | copies `site/` plus `data/history.csv`, `data/status.json` and `data/news.json` into one folder and deploys it to GitHub Pages |

U.S. markets close at 21:00 UTC (16:00 New York, standard time), so the 21:37
run records the day's close. The 22:47 run is a backup in case GitHub delays
or drops the first one. If both run, the second simply replaces the day's data.

**Secrets:** none need to be configured. The source needs no API key. The
workflow uses the automatic `GITHUB_TOKEN` (exposed to `gh` as `GH_TOKEN`) with
`contents: write`, `issues: write`, `pages: write` and `id-token: write`. No
credential is stored in any file. If a source with a key were added later, the key
would go in **Settings → Secrets and variables → Actions** and be read from an
environment variable in `daily.yml`, never written to the repository.

**Pages:** in **Settings → Pages**, the source is **GitHub Actions**. The site is
served at https://jalmanza12.github.io/stock-market-tracker/.

## Files

| Path | What it does |
|---|---|
| `src/config.py` | Tracked stocks (ticker → name, sector), file paths, history columns, number of movers |
| `src/fetch.py` | Source registry; downloads each source, validates it, saves the gzip raw file, records ok/failed |
| `src/transform.py` | Converts a Yahoo raw response to rows with the common columns; the daily-change calculation |
| `src/history.py` | Rebuilds `data/history.csv` from every raw file (`python -m src.history`) |
| `src/news.py` | Parses the RSS news sources, matches headlines to tickers, builds `data/news.json` (`python -m src.news`) |
| `src/status.py` | Compares the latest day with the previous one; writes `data/status.json` |
| `src/issues.py` | Move rule, Issue body, and create/update/close of daily Issues via the `gh` CLI |
| `src/pipeline.py` | Runs fetch → history → status → issue (`python -m src.pipeline`) |
| `src/trends.py` | Python reference implementation of the Trends figures |
| `scripts/trends_from_js.js` | Runs `site/analytics.js` in Node, for the cross-check test |
| `tests/test_transform.py` | Source conversion to common columns, missing values, move calculation |
| `tests/test_history.py` | One row per item per day, sorting, dates, empty values, reproducible rebuild |
| `tests/test_pipeline.py` | Same-day rerun, failed/invalid sources, status fields, new/gone, move ranking, Issue body |
| `tests/test_news.py` | RSS parsing, ticker matching, `news.json` built from raw, news never touches history, failed feed |
| `tests/test_trends.py` | Trends numbers from the browser code equal the Python computation |
| `tests/helpers.py`, `tests/fixtures/` | Test builders and a real saved Yahoo response |
| `site/index.html`, `site/app.js` | Today page |
| `site/browse.html`, `site/browse.js` | Browse page |
| `site/trends.html`, `site/trends.js` | Trends page |
| `site/analytics.js` | Trends calculations (pure functions, shared with the Node cross-check) |
| `site/common.js` | Data loading, CSV parsing, formatting, service-worker registration, install button |
| `site/styles.css` | Shared design system for all pages (light and dark) |
| `site/manifest.json`, `site/service-worker.js`, `site/icons/` | Installable app and offline support |
| `site/vendor/chart.umd.min.js` | Chart.js 4.4.7, stored in the repo so charts work offline |
| `data/raw/<date>/yahoo.json.gz` | Raw daily responses, compressed |
| `data/history.csv` | History, one row per stock per day |
| `data/raw/<date>/cnbc_news.xml.gz`, `yahoo_news.xml.gz` | Raw daily news feeds, compressed |
| `data/news.json` | Latest market and stock headlines |
| `data/status.json` | Status of the latest run |
| `.github/workflows/tests.yml` | Runs pytest on every push and pull request |
| `.github/workflows/daily.yml` | Daily schedule: runs the pipeline, opens the Issue, commits `data/`, deploys the site |
| `.github/workflows/pages.yml` | Deploys `site/` plus the two data files to GitHub Pages (with retries) |
| `README.md` | This file |
| `requirements.txt` | Python dependencies (`pytest`) |
