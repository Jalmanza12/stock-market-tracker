"""Daily GitHub Issue: the move rule, the issue body, and publishing via the gh CLI.

Move rule: a stock's move is abs(daily_change_pct), where
daily_change_pct = (price - previous_close) / previous_close * 100.
The issue lists the TOP_MOVERS stocks with the largest moves (ties broken by
ticker). Stocks with no daily_change_pct are not ranked.
"""
import json
import os
import subprocess

from .config import TOP_MOVERS

LABEL = "daily-report"


def rank_movers(day_rows, n=TOP_MOVERS):
    ranked = [r for r in day_rows.values() if r.get("daily_change_pct") is not None]
    ranked.sort(key=lambda r: (-abs(r["daily_change_pct"]), r["item_id"]))
    return ranked[:n]


def biggest_gain_loss(day_rows):
    valid = [r for r in day_rows.values() if r.get("daily_change_pct") is not None]
    if not valid:
        return None, None
    gain = max(valid, key=lambda r: (r["daily_change_pct"], r["item_id"]))
    loss = min(valid, key=lambda r: (r["daily_change_pct"], r["item_id"]))
    return gain, loss


def _money(v):
    return "—" if v is None else f"${v:,.2f}"


def _signed_money(v):
    return "—" if v is None else f"{'+' if v >= 0 else '-'}${abs(v):,.2f}"


def _pct(v):
    return "—" if v is None else f"{v:+.2f}%"


def build_body(status, cur, prev, new, gone, news=None):
    ok = sum(1 for s in status["sources"] if s["ok"])
    failed = len(status["sources"]) - ok
    lines = [
        "## Daily Stock Market Summary",
        "",
        f"- **Run time (UTC):** {status['run_time']}",
        f"- **Stocks tracked today:** {len(cur)}",
        f"- **Sources:** {ok} succeeded, {failed} failed"
        + "".join(f"\n  - `{s['name']}`: {'ok' if s['ok'] else 'FAILED'} ({s['count']} items)"
                  + (f" — {s['error']}" if s.get("error") else "") for s in status["sources"]),
        f"- **Days with a successful run:** {status['days_with_success']} (since {status['first_run_date']})",
        "",
        f"### Top {TOP_MOVERS} movers",
        "",
        "Rule: rank by `abs(daily_change_pct)`, where "
        "`daily_change_pct = (price - previous_close) / previous_close * 100`.",
        "Old value = previous close, new value = latest price. "
        "*Prev run* is this stock's price in the previous pipeline run.",
        "",
    ]
    movers = rank_movers(cur)
    if movers:
        lines += [
            "| # | Ticker | Company | Sector | Previous close (old) | Price (new) | $ change | % change | Prev run |",
            "|---|---|---|---|---:|---:|---:|---:|---:|",
        ]
        for i, r in enumerate(movers, 1):
            p = prev.get(r["item_id"], {}).get("price")
            lines.append(
                f"| {i} | {r['item_id']} | {r['item']} | {r['sector']} | {_money(r['previous_close'])} | "
                f"{_money(r['price'])} | {_signed_money(r['daily_change'])} | {_pct(r['daily_change_pct'])} | {_money(p)} |"
            )
    else:
        lines.append("_No stock had a computable move today._")

    gain, loss = biggest_gain_loss(cur)
    lines += ["", "### Biggest gain and loss", ""]
    if gain:
        lines.append(f"- **Biggest gain:** {gain['item_id']} ({gain['item']}) {_money(gain['previous_close'])} → "
                     f"{_money(gain['price'])}, {_pct(gain['daily_change_pct'])}")
        lines.append(f"- **Biggest loss:** {loss['item_id']} ({loss['item']}) {_money(loss['previous_close'])} → "
                     f"{_money(loss['price'])}, {_pct(loss['daily_change_pct'])}")
    else:
        lines.append("_None today._")

    lines += ["", "### Appeared / disappeared since the previous run", ""]
    lines.append("- **Appeared:** " + (", ".join(f"{t} (new price {_money(cur[t]['price'])})" for t in new) or "none"))
    lines.append("- **Disappeared:** " + (", ".join(f"{t} (last price {_money(prev[t]['price'])})" for t in gone) or "none"))
    if news and (news.get("market") or news.get("stocks")):
        lines += ["", "### Market headlines", ""]
        lines += [f"- [{h['title']}]({h['link']}) — {h['publisher']}" for h in news.get("market", [])[:5]]
        movers_ids = {r["item_id"] for r in movers}
        about = [h for h in news.get("stocks", []) if movers_ids & set(h["tickers"])][:5]
        if about:
            lines += ["", "**About today's top movers:**", ""]
            lines += [f"- **{', '.join(t for t in h['tickers'] if t in movers_ids)}**: [{h['title']}]({h['link']}) — {h['publisher']}" for h in about]
    lines += ["", "_Opened automatically by the daily pipeline._", ""]
    return "\n".join(lines)


def _gh(*args, input_text=None):
    out = subprocess.run(["gh", *args], input=input_text, capture_output=True, text=True, check=True)
    return out.stdout


def publish(title, body, repo=None):
    """Create or update the issue titled `title`, then close older daily issues.

    A second run on the same day edits that day's issue instead of opening a new one.
    """
    repo = repo or os.environ.get("GITHUB_REPOSITORY")
    r = ["--repo", repo] if repo else []
    _gh("label", "create", LABEL, "--color", "1f6feb", "--description", "Daily pipeline report", "--force", *r)
    issues = json.loads(_gh("issue", "list", "--label", LABEL, "--state", "all", "--limit", "100",
                            "--json", "number,title,state", *r))
    same = [i for i in issues if i["title"] == title]
    if same:
        num = str(same[0]["number"])
        _gh("issue", "edit", num, "--body-file", "-", *r, input_text=body)
        if same[0]["state"] != "OPEN":
            _gh("issue", "reopen", num, *r)
    else:
        url = _gh("issue", "create", "--title", title, "--label", LABEL, "--body-file", "-", *r, input_text=body)
        num = url.strip().rsplit("/", 1)[-1]
    for i in issues:
        if i["state"] == "OPEN" and i["title"] != title:
            _gh("issue", "close", str(i["number"]), "--comment", f"Superseded by #{num}.", *r)
    return num
