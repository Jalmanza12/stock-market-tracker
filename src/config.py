"""Fixed settings for the tracker: the stock universe, paths, and the move rule size.

The tracked universe is a fixed list on purpose. It never changes based on
rankings or popularity, so every day lines up with every other day.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "raw"
HISTORY_PATH = DATA_DIR / "history.csv"
STATUS_PATH = DATA_DIR / "status.json"
NEWS_PATH = DATA_DIR / "news.json"

# ticker (item_id) -> (company name, sector)
STOCKS = {
    "AAPL": ("Apple", "Technology"),
    "MSFT": ("Microsoft", "Technology"),
    "NVDA": ("NVIDIA", "Technology"),
    "GOOGL": ("Alphabet", "Technology"),
    "AMZN": ("Amazon", "Technology"),
    "JPM": ("JPMorgan Chase", "Financial"),
    "BAC": ("Bank of America", "Financial"),
    "GS": ("Goldman Sachs", "Financial"),
    "V": ("Visa", "Financial"),
    "MA": ("Mastercard", "Financial"),
    "WMT": ("Walmart", "Consumer"),
    "COST": ("Costco", "Consumer"),
    "JNJ": ("Johnson & Johnson", "Healthcare"),
    "LLY": ("Eli Lilly", "Healthcare"),
    "XOM": ("Exxon Mobil", "Energy"),
}

# Columns of data/history.csv, in order. The first four are fixed by the assignment.
HISTORY_COLUMNS = [
    "date",              # UTC date of the pipeline run (YYYY-MM-DD)
    "item_id",           # ticker symbol
    "item",              # company name
    "source",            # source name that produced the row
    "sector",
    "price",             # USD, latest regular-session price
    "previous_close",    # USD, close of the prior trading session
    "daily_change",      # USD, price - previous_close
    "daily_change_pct",  # percent, (price - previous_close) / previous_close * 100
    "volume",            # shares traded in the latest session
    "day_high",          # USD
    "day_low",           # USD
    "session_date",      # New York date of the trading session the price belongs to
]

# How many movers the daily issue and Today page list.
TOP_MOVERS = 5
