"""History logic: one row per item per day, sorting, missing values, reproducibility."""
import csv

from src.config import HISTORY_COLUMNS
from src.fetch import save_raw
from src.history import build_rows, rebuild
from tests.helpers import spark, ticker


def put(raw_dir, date, payload, name="yahoo.json.gz"):
    save_raw(raw_dir / date / name, payload)


def read(path):
    with open(path, newline="") as fh:
        return list(csv.DictReader(fh))


def test_one_row_per_item_per_day_sorted(tmp_path):
    raw = tmp_path / "raw"
    put(raw, "2026-12-02", spark(ticker("MSFT", 210, 200), ticker("AAPL", 105, 100)))
    put(raw, "2026-12-01", spark(ticker("XOM", 50, 49), ticker("AAPL", 100, 99)))
    rows = build_rows(raw)
    assert [(r["date"], r["item_id"]) for r in rows] == [
        ("2026-12-01", "AAPL"), ("2026-12-01", "XOM"),
        ("2026-12-02", "AAPL"), ("2026-12-02", "MSFT"),
    ]


def test_date_comes_from_the_raw_folder(tmp_path):
    raw = tmp_path / "raw"
    put(raw, "2026-12-05", spark(ticker("AAPL", 100, 99)))
    assert build_rows(raw)[0]["date"] == "2026-12-05"


def test_day_without_raw_file_has_no_rows(tmp_path):
    raw = tmp_path / "raw"
    put(raw, "2026-12-01", spark(ticker("AAPL", 100, 99)))
    (raw / "2026-12-02").mkdir()  # the source failed that day: folder but no file
    put(raw, "2026-12-03", spark(ticker("AAPL", 102, 100)))
    assert sorted({r["date"] for r in build_rows(raw)}) == ["2026-12-01", "2026-12-03"]


def test_csv_columns_and_empty_missing_values(tmp_path):
    raw = tmp_path / "raw"
    put(raw, "2026-12-01", spark(ticker("AAPL", 100, None, volume=None)))
    out = tmp_path / "history.csv"
    rebuild(raw, out)
    with open(out, newline="") as fh:
        header = next(csv.reader(fh))
    assert header == HISTORY_COLUMNS
    assert header[:4] == ["date", "item_id", "item", "source"]
    row = read(out)[0]
    assert row["previous_close"] == "" and row["volume"] == "" and row["daily_change_pct"] == ""
    assert row["price"] == "100.0"


def test_rebuild_from_raw_is_reproducible(tmp_path):
    raw = tmp_path / "raw"
    put(raw, "2026-12-01", spark(ticker("AAPL", 100, 99), ticker("JPM", 300, 310)))
    put(raw, "2026-12-02", spark(ticker("AAPL", 101.5, 100)))
    out = tmp_path / "history.csv"
    rebuild(raw, out)
    first = out.read_bytes()
    out.unlink()  # delete the history and build it again from raw alone
    rebuild(raw, out)
    assert out.read_bytes() == first


def test_rebuild_ignores_a_stale_history_file(tmp_path):
    raw = tmp_path / "raw"
    put(raw, "2026-12-01", spark(ticker("AAPL", 100, 99)))
    out = tmp_path / "history.csv"
    out.write_text("date,item_id,item,source\n1999-01-01,FAKE,Fake,x\n")
    rebuild(raw, out)
    assert [r["item_id"] for r in read(out)] == ["AAPL"]


def test_unknown_files_are_ignored(tmp_path):
    raw = tmp_path / "raw"
    put(raw, "2026-12-01", spark(ticker("AAPL", 100, 99)))
    (raw / "2026-12-01" / "notes.txt").write_text("hi")
    (raw / "junk").mkdir()
    assert len(build_rows(raw)) == 1
