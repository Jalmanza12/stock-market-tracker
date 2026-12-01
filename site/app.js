/* Today page: last run, source status, counts, latest values and the biggest moves. */
(async function () {
  "use strict";
  const { loadData, latestView, rankMovers, money, signedMoney, pct, compact, esc, fmtTime, changeCell, sectorColor,
          css, arrow, showError, priceSeries, sparkline, heatColor, pill, stockCell, SECTORS } = ST;
  const TOP = 5;
  const $ = id => document.getElementById(id);

  let data;
  try { data = await loadData(); } catch (e) { showError($("root"), e); return; }
  const { rows, status } = data;
  const { latestDate, items } = latestView(rows);
  const today = items.filter(r => !r.stale);
  const series = priceSeries(rows);

  // ---- hero: market summary, breadth, counts, source status, biggest gain/loss
  const withPct = today.filter(r => r.daily_change_pct !== null);
  const up = withPct.filter(r => r.daily_change_pct > 0).length;
  const down = withPct.filter(r => r.daily_change_pct < 0).length;
  const flat = withPct.length - up - down;
  const avg = withPct.length ? withPct.reduce((s, r) => s + r.daily_change_pct, 0) / withPct.length : null;
  const best = withPct.reduce((a, r) => (!a || r.daily_change_pct > a.daily_change_pct ? r : a), null);
  const worst = withPct.reduce((a, r) => (!a || r.daily_change_pct < a.daily_change_pct ? r : a), null);
  const session = today[0] && today[0].session_date;
  const sessionLabel = session ? new Date(session + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : latestDate;
  const mood = up > down ? "More stocks rose than fell" : down > up ? "More stocks fell than rose" : "An even split";
  const total = Math.max(withPct.length, 1);
  const extreme = (label, r) => r ? `
    <div class="extreme"><span class="k">${label}</span>
      <span class="t">${esc(r.item_id)}<small>${esc(r.item)}</small></span>
      <span class="p ${r.daily_change_pct >= 0 ? "up" : "down"}">${arrow(r.daily_change_pct)}${Math.abs(r.daily_change_pct).toFixed(2)}%</span>
      <span class="d">${money(r.previous_close)} → ${money(r.price)} (${signedMoney(r.daily_change)})</span></div>` : "";
  const ng = list => (list.length ? list.map(esc).join(", ") : "none");

  $("hero").innerHTML = `
    <div>
      <div class="eyebrow">Market today · ${esc(sessionLabel)}</div>
      <h1>${mood}: ${up} up, ${down} down</h1>
      <p class="lede">Across ${withPct.length} tracked stocks the average daily move was <strong>${pct(avg)}</strong>.</p>
      <div class="breadth" role="img" aria-label="${up} up, ${down} down, ${flat} unchanged">
        <span class="b-up" style="width:${up / total * 100}%"></span>${flat ? `<span class="b-flat" style="width:${flat / total * 100}%"></span>` : ""}<span class="b-down" style="width:${down / total * 100}%"></span>
      </div>
      <div class="breadth-legend"><span>▲ ${up} advancing</span>${flat ? `<span>■ ${flat} unchanged</span>` : ""}<span>▼ ${down} declining</span></div>
      <div class="hero-meta">
        <div><div class="k">Stocks tracked</div><div class="v">${status.items}</div><div class="n">${items.length} in history</div></div>
        <div><div class="k">Successful days</div><div class="v">${status.days_with_success}</div><div class="n">since ${esc(status.first_run_date || "—")}</div></div>
        <div><div class="k">Last run</div><div class="v" style="font-size:16px;padding-top:4px">${new Date(status.run_time).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div><div class="n">${esc(status.run_time.replace("T", " ").replace("Z", " UTC"))}</div></div>
        <div><div class="k">New / gone</div><div class="v">${status.new_today.length} / ${status.gone_today.length}</div><div class="n">new: ${ng(status.new_today)} · gone: ${ng(status.gone_today)}</div></div>
      </div>
    </div>
    <div class="hero-side">
      ${extreme("Biggest gain", best)}
      ${extreme("Biggest loss", worst)}
      <div><div class="eyebrow" style="margin-bottom:8px">Sources</div><div class="src-row">
        ${status.sources.map(s => `<span class="src ${s.ok ? "" : "fail"}" title="${esc(s.error || "")}">${esc(s.name)} · ${s.ok ? "OK" : "FAILED"} · ${s.count} items</span>`).join("")}
      </div></div>
    </div>`;

  // ---- top mover cards with sparklines
  const movers = rankMovers(items, TOP);
  $("movers").innerHTML = movers.map((r, i) => `
    <div class="mover" style="--c:${sectorColor(r.sector)}" title="${esc(r.item)} · ${esc(r.sector)}">
      <span class="rank">#${i + 1}</span>
      <div class="tk">${esc(r.item_id)}</div><div class="nm">${esc(r.item)}</div>
      <div class="px">${money(r.price)}</div>
      <div class="ch">${pill(r.daily_change_pct)}<span class="${r.daily_change >= 0 ? "up" : "down"}">${signedMoney(r.daily_change)}</span></div>
      ${sparkline(series.get(r.item_id), { w: 160, h: 38, cls: "" })}
    </div>`).join("") || `<p class="muted">No moves to rank yet.</p>`;

  // ---- sector heatmap
  const hm = SECTORS.map(sec => [sec, today.filter(r => r.sector === sec).sort((a, b) => (b.daily_change_pct ?? -1e9) - (a.daily_change_pct ?? -1e9))])
    .filter(([, list]) => list.length);
  $("heatmap").innerHTML = hm.map(([sec, list]) => {
    const avgSec = list.reduce((s, r) => s + (r.daily_change_pct || 0), 0) / list.length;
    return `<div class="hm-row"><div class="hm-sector"><span class="dot" style="background:${sectorColor(sec)}"></span><span>${esc(sec)}<br><span class="${avgSec >= 0 ? "up" : "down"}" style="font-weight:700">${pct(avgSec)}</span></span></div>
      <div class="hm-tiles">${list.map(r => { const c = heatColor(r.daily_change_pct);
        return `<div class="hm-tile" style="background:${c.bg};color:${c.fg}" title="${esc(r.item)}: ${pct(r.daily_change_pct)} (${money(r.previous_close)} → ${money(r.price)})"><span class="t">${esc(r.item_id)}</span><span class="p">${pct(r.daily_change_pct)}</span></div>`; }).join("")}</div></div>`;
  }).join("");
  $("hm-bar").style.background = `linear-gradient(90deg, ${heatColor(-3).bg}, ${heatColor(-0.0001).bg} 48%, ${heatColor(0.0001).bg} 52%, ${heatColor(3).bg})`;

  // ---- latest values table
  $("latest").innerHTML =
    `<thead><tr><th>Stock</th><th>Sector</th><th class="num">Price</th><th class="num">$ chg</th><th class="num">% chg</th>
      <th>Trend</th><th class="num">Volume</th><th class="num">Prev. run</th><th class="num">Since prev. run</th></tr></thead><tbody>` +
    items.map(r => `<tr>
      <td>${stockCell(r)}${r.stale ? `<span class="tag">not in latest run</span>` : ""}</td>
      <td><span class="badge"><span class="dot" style="background:${sectorColor(r.sector)}"></span>${esc(r.sector)}</span></td>
      <td class="num"><strong>${money(r.price)}</strong></td>
      <td class="num chg ${r.daily_change > 0 ? "up" : r.daily_change < 0 ? "down" : ""}">${signedMoney(r.daily_change)}</td>
      <td class="num">${pill(r.daily_change_pct)}</td>
      <td title="Previous close before the first run, then each run's price">${sparkline(series.get(r.item_id))}</td>
      <td class="num">${compact(r.volume)}</td>
      <td class="num">${money(r.prev_run_price)}${r.prev_run_date ? `<span class="subnum">${r.prev_run_date}</span>` : `<span class="subnum">first run</span>`}</td>
      <td class="num">${pill(r.change_since_run_pct)}</td>
    </tr>`).join("") + "</tbody>";

  // ---- daily % chart: one bar per stock, sorted; color + ▲▼ sign carry direction
  const sorted = withPct.slice().sort((a, b) => b.daily_change_pct - a.daily_change_pct);
  const upC = css("--up"), downC = css("--down");
  $("daily-box").style.height = Math.max(280, sorted.length * 26 + 40) + "px";
  new Chart($("daily-chart"), {
    type: "bar",
    data: {
      labels: sorted.map(r => r.item_id),
      datasets: [{ label: "Daily % change", data: sorted.map(r => r.daily_change_pct),
        backgroundColor: sorted.map(r => r.daily_change_pct >= 0 ? upC : downC),
        borderRadius: 4, borderSkipped: false, barPercentage: 0.72, categoryPercentage: 0.9 }],
    },
    options: {
      indexAxis: "y",
      plugins: { legend: { display: false },
        tooltip: { callbacks: { label: c => { const r = sorted[c.dataIndex]; return `${r.item}: ${pct(r.daily_change_pct)} (${money(r.previous_close)} → ${money(r.price)})`; } } } },
      scales: { x: { ticks: { callback: v => v + "%" }, grid: { color: css("--grid") }, border: { display: false } },
                y: { grid: { display: false }, border: { display: false }, ticks: { font: { family: css("--mono"), weight: "600" } } } },
    },
  });
})();
