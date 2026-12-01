// Run site/analytics.js (the exact code the Trends page uses) on a history.csv in Node
// and print its per-stock results as JSON. Used by tests/test_trends.py.
const fs = require("fs");
const path = require("path");
const A = require(path.join(__dirname, "..", "site", "analytics.js"));
const NUMERIC = ["price", "previous_close", "daily_change", "daily_change_pct", "volume", "day_high", "day_low"];
const [header, ...lines] = fs.readFileSync(process.argv[2], "utf8").trim().split("\n").map(l => l.split(","));
const rows = lines.map(c => Object.fromEntries(header.map((h, i) => [h, NUMERIC.includes(h) ? (c[i] === "" ? null : Number(c[i])) : c[i]])));
const stocks = A.perStock(rows).map(s => ({
  item_id: s.item_id, sessions: s.sessions, cum_return: s.cum_return, mean_pct: s.mean_pct, median_pct: s.median_pct,
  volatility: s.volatility, since_first: s.since_first, up_days: s.up_days, down_days: s.down_days, avg_volume: s.avg_volume,
  biggest: s.biggest ? s.biggest.daily_change_pct : null,
}));
console.log(JSON.stringify({ stocks, sectors: A.sectorPerformance(A.perStock(rows)), breadth: A.breadth(rows) }));
