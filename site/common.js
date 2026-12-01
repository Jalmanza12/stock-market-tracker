/* Shared helpers for all pages: data loading, CSV parsing, formatting, PWA setup.
   Every number on the site is computed here in the browser from data/history.csv
   and data/status.json - nothing is hard-coded. */
(function () {
  "use strict";

  const NUMERIC = ["price", "previous_close", "daily_change", "daily_change_pct", "volume", "day_high", "day_low"];
  const SECTORS = ["Technology", "Financial", "Consumer", "Healthcare", "Energy"];

  // Minimal RFC 4180 CSV parser (handles quoted fields with commas and quotes).
  function parseCSV(text) {
    const out = [];
    let row = [], field = "", i = 0, q = false;
    while (i < text.length) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); field = "";
        if (row.length > 1 || row[0] !== "") out.push(row);
        row = [];
      } else field += c;
      i++;
    }
    if (field !== "" || row.length) { row.push(field); out.push(row); }
    return out;
  }

  function parseHistory(text) {
    const [header, ...lines] = parseCSV(text);
    return lines.map(cells => {
      const r = {};
      header.forEach((h, j) => {
        const v = cells[j] === undefined ? "" : cells[j];
        // empty cell = value not reported; keep it null, never 0
        r[h] = NUMERIC.includes(h) ? (v === "" ? null : Number(v)) : v;
      });
      return r;
    });
  }

  async function fetchText(path) {
    const res = await fetch(path, { cache: "no-cache" });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.text();
  }

  async function loadData() {
    const [csv, status] = await Promise.all([fetchText("data/history.csv"), fetchText("data/status.json")]);
    const rows = parseHistory(csv);
    return { rows, status: JSON.parse(status), dates: [...new Set(rows.map(r => r.date))].sort() };
  }

  // Latest row per item, plus that item's row from the previous run date.
  function latestView(rows) {
    const dates = [...new Set(rows.map(r => r.date))].sort();
    const latestDate = dates[dates.length - 1];
    const byItem = new Map();
    for (const r of rows) {
      if (!byItem.has(r.item_id)) byItem.set(r.item_id, []);
      byItem.get(r.item_id).push(r);
    }
    const items = [];
    for (const [id, list] of byItem) {
      list.sort((a, b) => a.date.localeCompare(b.date));
      const latest = list[list.length - 1];
      const prevRun = list.length > 1 ? list[list.length - 2] : null;
      const sinceRun = prevRun && prevRun.price ? (latest.price - prevRun.price) / prevRun.price * 100 : null;
      items.push({ ...latest, prev_run_price: prevRun ? prevRun.price : null, prev_run_date: prevRun ? prevRun.date : null,
                   change_since_run_pct: sinceRun, stale: latest.date !== latestDate });
    }
    items.sort((a, b) => a.item_id.localeCompare(b.item_id));
    return { latestDate, items };
  }

  function rankMovers(items, n) {
    return items.filter(r => r.daily_change_pct !== null && !r.stale)
      .sort((a, b) => Math.abs(b.daily_change_pct) - Math.abs(a.daily_change_pct) || a.item_id.localeCompare(b.item_id))
      .slice(0, n);
  }

  // formatting
  const nf2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = v => v === null || v === undefined || Number.isNaN(v) ? "—" : "$" + nf2.format(v);
  const signedMoney = v => v === null || v === undefined ? "—" : (v >= 0 ? "+" : "−") + "$" + nf2.format(Math.abs(v));
  const pct = (v, d = 2) => v === null || v === undefined || Number.isNaN(v) ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) + "%";
  const int = v => v === null || v === undefined ? "—" : Math.round(v).toLocaleString("en-US");
  const compact = v => v === null || v === undefined ? "—" : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
  const dir = v => v === null || v === undefined ? "" : v > 0 ? "up" : v < 0 ? "down" : "";
  const arrow = v => v === null || v === undefined ? "" : v > 0 ? "▲ " : v < 0 ? "▼ " : "■ ";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtTime = iso => {
    if (!iso) return "—";
    const d = new Date(iso);
    return d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) + " local · " + iso.replace("T", " ").replace("Z", " UTC");
  };
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const sectorColor = s => css("--s-" + String(s).toLowerCase()) || css("--accent");

  function changeCell(v, formatter) {
    return `<td class="num chg ${dir(v)}">${v === null || v === undefined ? "—" : arrow(v) + formatter(v)}</td>`;
  }

  function showError(el, err) {
    el.innerHTML = `<div class="error">Could not load data: ${esc(err.message)}. If you are offline and have never opened the site online, there is no saved data yet.</div>`;
  }

  // PWA: service worker, offline banner, install button
  function setupPWA() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => navigator.serviceWorker.register("service-worker.js").catch(() => {}));
    }
    const banner = document.getElementById("offline-banner");
    const update = () => banner && banner.classList.toggle("show", !navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    update();
    let deferred = null;
    const btn = document.getElementById("install-btn");
    window.addEventListener("beforeinstallprompt", e => {
      e.preventDefault(); deferred = e;
      if (btn) btn.style.display = "inline-block";
    });
    if (btn) btn.addEventListener("click", async () => {
      if (!deferred) return;
      deferred.prompt(); await deferred.userChoice; deferred = null; btn.style.display = "none";
    });
  }

  // Chart.js defaults so every chart shares the site's fonts and colors.
  function chartDefaults() {
    if (!window.Chart) return;
    Chart.defaults.font.family = css("--font");
    Chart.defaults.font.size = 12;
    Chart.defaults.color = css("--text-2");
    Chart.defaults.borderColor = css("--grid");
    Chart.defaults.plugins.tooltip.backgroundColor = "rgba(20,24,30,.92)";
    Chart.defaults.plugins.tooltip.padding = 10;
    Chart.defaults.plugins.legend.labels.boxWidth = 10;
    Chart.defaults.plugins.legend.labels.boxHeight = 10;
    Chart.defaults.maintainAspectRatio = false;
    Chart.defaults.animation = { duration: 250 };
  }

  setupPWA();
  chartDefaults();

  window.ST = { NUMERIC, SECTORS, parseCSV, parseHistory, loadData, latestView, rankMovers,
    money, signedMoney, pct, int, compact, dir, arrow, esc, fmtTime, css, sectorColor, changeCell, showError };
})();
