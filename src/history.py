"""Build data/history.csv from the raw files alone.

The history is rebuilt from scratch on every run: it never reads the old
history.csv. Deleting history.csv and running `python -m src.history`
recreates the same file byte for byte.
"""
import csv
import io
import re
import sys
from pathlib import Path

from .config import HISTORY_COLUMNS, HISTORY_PATH, RAW_DIR
from .fetch import load_raw
from .transform import PARSERS

DATE_DIR = re.compile(r"^\d{4}-\d{2}-\d{2}$")
RAW_FILE = re.compile(r"^(?P<source>[a-z0-9_]+)\.(?P<fmt>[a-z]+)\.gz$")


def raw_files(raw_dir: Path):
    """Yield (date, source, path) for every raw file, oldest date first."""
    raw_dir = Path(raw_dir)
    if not raw_dir.exists():
        return
    for day in sorted(p for p in raw_dir.iterdir() if p.is_dir() and DATE_DIR.match(p.name)):
        for f in sorted(day.iterdir()):
            m = RAW_FILE.match(f.name)
            if m and m.group("source") in PARSERS:
                yield day.name, m.group("source"), f


def build_rows(raw_dir: Path) -> list:
    """One row per item per day, sorted by date then item_id.

    If two sources report the same ticker on the same day, the first source
    in alphabetical order wins, so the result is deterministic.
    """
    seen = {}
    for date, source, path in raw_files(raw_dir):
        for row in PARSERS[source](load_raw(path)):
            key = (date, row["item_id"])
            if key not in seen:
                seen[key] = {"date": date, **row}
    return [seen[k] for k in sorted(seen)]


def _fmt(value):
    if value is None:
        return ""  # a value the source did not report stays empty
    if isinstance(value, float):
        return repr(value)
    return str(value)


def to_csv(rows: list) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(HISTORY_COLUMNS)
    for row in rows:
        writer.writerow([_fmt(row.get(col)) for col in HISTORY_COLUMNS])
    return buf.getvalue()


def write_history(rows: list, path: Path = HISTORY_PATH) -> None:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(to_csv(rows), encoding="utf-8")


def rebuild(raw_dir: Path = RAW_DIR, path: Path = HISTORY_PATH) -> list:
    rows = build_rows(raw_dir)
    write_history(rows, path)
    return rows


if __name__ == "__main__":
    rows = rebuild()
    print(f"wrote {len(rows)} rows to {HISTORY_PATH}", file=sys.stderr)
