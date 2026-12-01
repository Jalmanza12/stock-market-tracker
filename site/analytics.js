/* Pure analytics over history rows. No DOM: the Trends page uses it in the browser,
   and scripts/check_trends.js runs the same file in Node to cross-check the numbers
   against an independent Python computation from history.csv. */
(function (root) {
  "use strict";

  const byItem = rows => {
    const m = new Map();
    for (const r of rows) {
      if (!m.has(r.item_id)) m.set(r.item_id, []);
      m.get(r.item_id).push(r);
    }
    for (const list of m.values()) list.sort((a, b) => a.date.localeCompare(b.date));
    return m;
  };

  /* One row per stock per trading session. A run on a weekend or holiday sees the
     same session as the run before it (same session_date), and counting its
     daily_change_pct again would double-count that day's move, so only the first
     run that saw each session is kept. */
  function sessions(rows) {
    const out = [];
    for (const list of byItem(rows).values()) {
      const seen = new Set();
      for (const r of list) {
        const key = r.session_date || r.date;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(r);
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.item_id.localeCompare(b.item_id));
  }

  const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
  const median = a => {
    if (!a.length) return null;
    const s = a.slice().sort((x, y) => x - y), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  // sample standard deviation (divides by n - 1); undefined below two values
  const stdev = a => {
    if (a.length < 2) return null;
    const mu = mean(a);
    return Math.sqrt(a.reduce((s, v) => s + (v - mu) ** 2, 0) / (a.length - 1));
  };

  function perStock(rows) {
    const sess = byItem(sessions(rows));
    const all = byItem(rows);
    const out = [];
    for (const [id, list] of all) {
      const s = sess.get(id) || [];
      const pcts = s.map(r => r.daily_change_pct).filter(v => v !== null);
      const prices = list.map(r => r.price).filter(v => v !== null);
      const vols = s.map(r => r.volume).filter(v => v !== null);
      const withPct = s.filter(r => r.daily_change_pct !== null);
      const best = withPct.reduce((a, r) => (!a || r.daily_change_pct > a.daily_change_pct ? r : a), null);
      const worst = withPct.reduce((a, r) => (!a || r.daily_change_pct < a.daily_change_pct ? r : a), null);
      const biggest = withPct.reduce((a, r) => (!a || Math.abs(r.daily_change_pct) > Math.abs(a.daily_change_pct) ? r : a), null);
      const priced = list.filter(r => r.price !== null);
      const first = priced[0], last = priced[priced.length - 1];
      out.push({
        item_id: id, item: list[0].item, sector: list[0].sector,
        runs: list.length, sessions: s.length,
        // compounded return over the tracked sessions: prod(1 + pct/100) - 1
        cum_return: pcts.length ? (pcts.reduce((p, v) => p * (1 + v / 100), 1) - 1) * 100 : null,
        mean_pct: mean(pcts), median_pct: median(pcts), volatility: stdev(pcts),
        best, worst, biggest,
        up_days: pcts.filter(v => v > 0).length, down_days: pcts.filter(v => v < 0).length,
        avg_volume: mean(vols),
        min_price: prices.length ? Math.min(...prices) : null, max_price: prices.length ? Math.max(...prices) : null,
        first_date: first ? first.date : null, first_price: first ? first.price : null,
        last_date: last ? last.date : null, last_price: last ? last.price : null,
        since_first: first && last && first.price ? (last.price - first.price) / first.price * 100 : null,
      });
    }
    return out.sort((a, b) => a.item_id.localeCompare(b.item_id));
  }

  function sectorPerformance(stocks) {
    const m = new Map();
    for (const s of stocks) {
      if (s.cum_return === null) continue;
      if (!m.has(s.sector)) m.set(s.sector, []);
      m.get(s.sector).push(s);
    }
    return [...m].map(([sector, list]) => ({
      sector, stocks: list.map(s => s.item_id), avg_return: mean(list.map(s => s.cum_return)),
    })).sort((a, b) => b.avg_return - a.avg_return || a.sector.localeCompare(b.sector));
  }

  // per session date: how many stocks rose, fell, or were flat
  function breadth(rows) {
    const m = new Map();
    for (const r of sessions(rows)) {
      if (r.daily_change_pct === null) continue;
      const d = r.session_date || r.date;
      if (!m.has(d)) m.set(d, { date: d, up: 0, down: 0, flat: 0, avg: [] });
      const e = m.get(d);
      if (r.daily_change_pct > 0) e.up++; else if (r.daily_change_pct < 0) e.down++; else e.flat++;
      e.avg.push(r.daily_change_pct);
    }
    return [...m.values()].map(e => ({ ...e, avg: mean(e.avg) })).sort((a, b) => a.date.localeCompare(b.date));
  }

  const api = { sessions, perStock, sectorPerformance, breadth, mean, median, stdev };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Analytics = api;
})(typeof window !== "undefined" ? window : globalThis);
