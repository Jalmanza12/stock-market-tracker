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
    const data = { rows, status: JSON.parse(status), dates: [...new Set(rows.map(r => r.date))].sort() };
    const live = document.getElementById("live");
    if (live) {
      const t = new Date(data.status.run_time);
      live.textContent = "Updated " + t.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      live.title = "Last pipeline run " + data.status.run_time;
      live.classList.toggle("off", !data.status.sources.every(s => s.ok));
    }
    return data;
  }

  // news.json is optional: a missing or failed news file must never break a page
  async function loadNews() {
    try { return JSON.parse(await fetchText("data/news.json")); } catch { return null; }
  }
  const timeAgo = iso => {
    if (!iso) return "";
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + "m ago";
    if (m < 48 * 60) return Math.round(m / 60) + "h ago";
    return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };

  /* Price path per stock for sparklines: the previous close before its first
     tracked run, then its price on each run date (all from history.csv). */
  function priceSeries(rows) {
    const m = new Map();
    for (const r of rows.slice().sort((a, b) => a.date.localeCompare(b.date))) {
      if (!m.has(r.item_id)) m.set(r.item_id, r.previous_close !== null ? [r.previous_close] : []);
      if (r.price !== null) m.get(r.item_id).push(r.price);
    }
    return m;
  }

  // Inline SVG sparkline; green if the path ends above where it started, red if below.
  function sparkline(values, { w = 96, h = 30, cls = "spark" } = {}) {
    const v = (values || []).filter(x => x !== null && Number.isFinite(x));
    if (v.length < 2) return `<svg class="${cls}" viewBox="0 0 ${w} ${h}" aria-hidden="true"></svg>`;
    const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1, pad = 3;
    const pts = v.map((y, i) => [pad + i * (w - 2 * pad) / (v.length - 1), pad + (1 - (y - lo) / span) * (h - 2 * pad)]);
    const color = v[v.length - 1] >= v[0] ? css("--up") : css("--down");
    const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${h} L${pts[0][0].toFixed(1)} ${h} Z`;
    const last = pts[pts.length - 1];
    const id = "g" + Math.random().toString(36).slice(2, 8);
    return `<svg class="${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      <path d="${area}" fill="url(#${id})"/><path d="${line}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
      <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.4" fill="${color}"/></svg>`;
  }

  /* Diverging color for a % move: red (falls) - neutral gray (0) - green (rises),
     saturating at +/-3%. Returns background and a readable text color. */
  function heatColor(p) {
    const hex = s => s.replace("#", "").match(/../g).map(x => parseInt(x, 16));
    const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
    const neutral = hex(css("--flat") || "#d9dee6");
    if (p === null || p === undefined) return { bg: `rgb(${neutral})`, fg: css("--text-2") };
    const t = Math.min(Math.abs(p) / 3, 1);
    const end = hex(p >= 0 ? (css("--up") || "#0a7d32") : (css("--down") || "#c8312f"));
    const c = mix(neutral, end, 0.25 + 0.75 * t);
    const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
    return { bg: `rgb(${c})`, fg: lum > 0.6 ? "#121826" : "#ffffff" };
  }

  const pill = v => `<span class="pill-chg ${v > 0 ? "up" : v < 0 ? "down" : "flat"}">${v === null || v === undefined ? "—" : arrow(v) + Math.abs(v).toFixed(2) + "%"}</span>`;
  // text on a colored badge: dark on light hues (yellow, aqua), white otherwise
  const inkOn = color => {
    const m = String(color).replace("#", "").match(/../g);
    if (!m) return "#fff";
    const [r, g, b] = m.map(x => parseInt(x, 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? "#121826" : "#ffffff";
  };
  const stockCell = r => `<div class="stock"><span class="logo" style="background:${sectorColor(r.sector)};color:${inkOn(sectorColor(r.sector))}">${esc(r.item_id.slice(0, 4))}</span>
    <span><span class="tk">${esc(r.item_id)}</span><span class="nm">${esc(r.item)}</span></span></div>`;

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
    money, signedMoney, pct, int, compact, dir, arrow, esc, fmtTime, css, sectorColor, changeCell, showError,
    priceSeries, sparkline, heatColor, pill, stockCell, inkOn, loadNews, timeAgo };
})();
