/* Today page: last run, source status, counts, latest values and the biggest moves. */
(async function () {
  "use strict";
  const { loadData, latestView, rankMovers, money, signedMoney, pct, int, compact, esc, fmtTime, changeCell, sectorColor, css, arrow, dir, showError } = ST;
  const TOP = 5;

  let data;
  try { data = await loadData(); } catch (e) { showError(document.getElementById("root"), e); document.getElementById("asof").textContent = ""; return; }
  const { rows, status } = data;
  const { latestDate, items } = latestView(rows);
  const today = items.filter(r => !r.stale);

  document.getElementById("asof").textContent =
    `Last pipeline run: ${fmtTime(status.run_time)} · latest data date ${latestDate || "—"} (UTC)`;

  // KPI tiles
  const withPct = today.filter(r => r.daily_change_pct !== null);
  const up = withPct.filter(r => r.daily_change_pct > 0).length;
  const down = withPct.filter(r => r.daily_change_pct < 0).length;
  const best = withPct.reduce((a, r) => (!a || r.daily_change_pct > a.daily_change_pct ? r : a), null);
  const worst = withPct.reduce((a, r) => (!a || r.daily_change_pct < a.daily_change_pct ? r : a), null);
  const okSources = status.sources.filter(s => s.ok).length;
  const tile = (label, value, note, cls = "") =>
    `<div class="tile"><div class="label">${label}</div><div class="value ${cls}">${value}</div><div class="note">${note}</div></div>`;
  document.getElementById("tiles").innerHTML = [
    tile("Stocks tracked", status.items, `in the latest run · ${items.length} in history`),
    tile("Days with a successful run", status.days_with_success, `since ${status.first_run_date || "—"}`),
    tile("Sources OK", `${okSources}/${status.sources.length}`, okSources === status.sources.length ? "all sources succeeded" : "see source status", okSources === status.sources.length ? "" : "down"),
    tile("Advancers / decliners", `<span class="up">${up}</span> / <span class="down">${down}</span>`, `${withPct.length - up - down} unchanged`),
    tile("Biggest gain", best ? `<span class="${dir(best.daily_change_pct)}">${arrow(best.daily_change_pct)}${pct(best.daily_change_pct)}</span>` : "—",
         best ? `${esc(best.item_id)} · ${money(best.previous_close)} → ${money(best.price)}` : "no data"),
    tile("Biggest loss", worst ? `<span class="${dir(worst.daily_change_pct)}">${arrow(worst.daily_change_pct)}${pct(worst.daily_change_pct)}</span>` : "—",
         worst ? `${esc(worst.item_id)} · ${money(worst.previous_close)} → ${money(worst.price)}` : "no data"),
  ].join("");

  // sources
  document.getElementById("sources").innerHTML = status.sources.map(s =>
    `<div class="source"><strong>${esc(s.name)}</strong><span class="pill ${s.ok ? "ok" : "fail"}">${s.ok ? "✓ OK" : "✕ FAILED"}</span>
     <span class="muted">${s.count} items</span>${s.error ? `<span class="down">${esc(s.error)}</span>` : ""}</div>`).join("");
  const ng = (label, list) => `${label}: ${list.length ? list.map(esc).join(", ") : "none"}`;
  document.getElementById("newgone").textContent =
    `${ng("Appeared since previous run", status.new_today)} · ${ng("Disappeared", status.gone_today)}`;

  // top movers table
  const movers = rankMovers(items, TOP);
  document.getElementById("movers").innerHTML =
    `<thead><tr><th>#</th><th>Stock</th><th class="num">Prev. close</th><th class="num">Price</th><th class="num">$ chg</th><th class="num">% chg</th></tr></thead><tbody>` +
    (movers.length ? movers.map((r, i) => `<tr><td>${i + 1}</td>
      <td><span class="ticker">${esc(r.item_id)}</span> <span class="muted">${esc(r.item)}</span></td>
      <td class="num">${money(r.previous_close)}</td><td class="num">${money(r.price)}</td>
      ${changeCell(r.daily_change, v => signedMoney(v).replace(/^[+−]/, ""))}${changeCell(r.daily_change_pct, v => pct(Math.abs(v)).replace("+", ""))}</tr>`).join("")
      : `<tr><td colspan="6" class="muted">No moves to rank yet.</td></tr>`) + "</tbody>";

  // latest values table
  document.getElementById("latest").innerHTML =
    `<thead><tr><th>Stock</th><th>Sector</th><th class="num">Price</th><th class="num">$ chg</th><th class="num">% chg</th>
      <th class="num">Volume</th><th class="num">Prev. run price</th><th class="num">Since prev. run</th></tr></thead><tbody>` +
    items.map(r => `<tr>
      <td><span class="ticker">${esc(r.item_id)}</span> <span class="muted">${esc(r.item)}</span>${r.stale ? ` <span class="pill fail">not in latest run</span>` : ""}</td>
      <td><span class="badge"><span class="dot" style="background:${sectorColor(r.sector)}"></span>${esc(r.sector)}</span></td>
      <td class="num">${money(r.price)}</td>
      ${changeCell(r.daily_change, v => signedMoney(v).replace(/^[+−]/, ""))}
      ${changeCell(r.daily_change_pct, v => pct(Math.abs(v)).replace("+", ""))}
      <td class="num">${compact(r.volume)}</td>
      <td class="num">${money(r.prev_run_price)}${r.prev_run_date ? `<div class="muted" style="font-size:12px">${r.prev_run_date}</div>` : ""}</td>
      ${changeCell(r.change_since_run_pct, v => pct(Math.abs(v)).replace("+", ""))}
    </tr>`).join("") + "</tbody>";

  // daily % chart: one bar per stock, sorted, green up / red down (sign also in the label)
  const sorted = withPct.slice().sort((a, b) => b.daily_change_pct - a.daily_change_pct);
  const upC = css("--up"), downC = css("--down");
  new Chart(document.getElementById("daily-chart"), {
    type: "bar",
    data: {
      labels: sorted.map(r => r.item_id),
      datasets: [{ label: "Daily % change", data: sorted.map(r => r.daily_change_pct),
        backgroundColor: sorted.map(r => r.daily_change_pct >= 0 ? upC : downC),
        borderRadius: 4, borderSkipped: "start", barPercentage: 0.8, categoryPercentage: 0.9 }],
    },
    options: {
      indexAxis: "y",
      plugins: { legend: { display: false },
        tooltip: { callbacks: { label: c => { const r = sorted[c.dataIndex]; return `${r.item}: ${pct(r.daily_change_pct)} (${money(r.previous_close)} → ${money(r.price)})`; } } } },
      scales: { x: { ticks: { callback: v => v + "%" }, grid: { color: css("--grid") } }, y: { grid: { display: false } } },
    },
  });
  document.getElementById("daily-box").style.height = Math.max(260, sorted.length * 24 + 40) + "px";
})();
