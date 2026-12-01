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

  // ---- market news (data/news.json, built by the pipeline from the raw RSS files)
  const news = await ST.loadNews();
  const moverIds = new Set(movers.map(r => r.item_id));
  const byId = new Map(items.map(r => [r.item_id, r]));
  const chipFor = t => { const r = byId.get(t); const c = sectorColor(r ? r.sector : "");
    return `<span class="news-tk" style="background:${c};color:${ST.inkOn(c)}" title="${esc(r ? r.item : t)} ${r ? pct(r.daily_change_pct) : ""}">${esc(t)}${r && r.daily_change_pct !== null ? ` ${arrow(r.daily_change_pct)}${Math.abs(r.daily_change_pct).toFixed(1)}%` : ""}</span>`; };
  const headline = h => `<li>
      <a href="${esc(h.link)}" target="_blank" rel="noopener noreferrer">${esc(h.title)}</a>
      ${h.summary ? `<p class="news-sum">${esc(h.summary)}</p>` : ""}
      <div class="news-meta">${(h.tickers || []).map(chipFor).join("")}<span>${esc(h.publisher)}${h.published ? " · " + ST.timeAgo(h.published) : ""}</span></div></li>`;
  if (!news || (!news.market.length && !news.stocks.length)) {
    $("news-meta").textContent = "No headlines available from the latest run.";
    $("news-market").innerHTML = $("news-stocks").innerHTML = `<li class="muted">—</li>`;
  } else {
    $("news-meta").textContent = `Headlines saved by the ${news.date} run · links open the publisher's site`;
    $("news-market").innerHTML = news.market.slice(0, 8).map(headline).join("") || `<li class="muted">The market feed was unavailable in the latest run.</li>`;
    // stock headlines: today's top movers first, then everything else, newest first within each
    const ordered = news.stocks.slice().sort((a, b) =>
      (b.tickers.some(t => moverIds.has(t)) - a.tickers.some(t => moverIds.has(t))) || (b.published || "").localeCompare(a.published || ""));
    const tickers = [...new Set(ordered.flatMap(h => h.tickers))].sort((a, b) => (moverIds.has(b) - moverIds.has(a)) || a.localeCompare(b));
    let filter = "";
    const drawStocks = () => {
      const list = ordered.filter(h => !filter || h.tickers.includes(filter)).slice(0, 8);
      $("news-stocks").innerHTML = list.map(headline).join("") || `<li class="muted">No headlines.</li>`;
      $("news-filter").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === filter)));
    };
    $("news-filter").innerHTML = `<button type="button" class="chip-btn" data-v="">All</button>` +
      tickers.map(t => `<button type="button" class="chip-btn" data-v="${esc(t)}"${moverIds.has(t) ? ' title="Top mover today"' : ""}>${moverIds.has(t) ? "🔥 " : ""}${esc(t)}</button>`).join("");
    $("news-filter").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { filter = b.dataset.v; drawStocks(); } });
    drawStocks();
  }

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
