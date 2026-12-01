"""Compare the latest day with the previous one and write data/status.json."""
import json
from pathlib import Path

from .config import STATUS_PATH


def dates_in(rows):
    return sorted({r["date"] for r in rows})


def day_rows(rows, date):
    return {r["item_id"]: r for r in rows if r["date"] == date}


def compare_days(rows, today):
    """Return (today_rows, previous_rows, new_ids, gone_ids) for `today`.

    `previous` is the latest date before `today` that has rows. On the very
    first day there is no previous day, so nothing counts as new or gone.
    """
    earlier = [d for d in dates_in(rows) if d < today]
    cur = day_rows(rows, today)
    prev = day_rows(rows, earlier[-1]) if earlier else {}
    if not prev:
        return cur, prev, [], []
    return cur, prev, sorted(set(cur) - set(prev)), sorted(set(prev) - set(cur))


def raw_dates(raw_dir: Path):
    raw_dir = Path(raw_dir)
    if not raw_dir.exists():
        return []
    return sorted(d.name for d in raw_dir.iterdir() if d.is_dir() and any(d.glob("*.gz")))


def build_status(rows, results, raw_dir, run_time, today):
    cur, _prev, new, gone = compare_days(rows, today)
    days = raw_dates(raw_dir)
    return {
        "run_time": run_time,
        "run_date": today,
        "first_run_date": days[0] if days else None,
        "days_with_success": len(days),
        "items": len(cur),
        "new_today": new,
        "gone_today": gone,
        "sources": [
            {"name": r["name"], "ok": r["ok"], "count": r["count"], "error": r.get("error")}
            for r in results
        ],
    }


def write_status(status, path: Path = STATUS_PATH):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(status, indent=2) + "\n", encoding="utf-8")
