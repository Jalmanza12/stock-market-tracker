/* Trends page: an explorer chart plus findings, every number computed here from history.csv. */
(async function () {
  "use strict";
  const { loadData, SECTORS, money, pct, compact, int, esc, fmtTime, css, sectorColor, showError, arrow, stockCell } = ST;
  const A = window.Analytics;
  const $ = id => document.getElementById(id);

  let data;
  try { data = await loadData(); } catch (e) { showError($("root"), e); $("asof").textContent = ""; return; }
  const { rows, dates } = data;
  const stocks = A.perStock(rows);
  const sess = A.sessions(rows);
  const sessionDates = [...new Set(sess.map(r => r.session_date || r.date))].sort();
  const nSessions = sessionDates.length;

  $("asof").textContent = `${rows.length} rows · ${stocks.length} stocks · ${dates.length} run date${dates.length === 1 ? "" : "s"} (${dates[0]} → ${dates[dates.length - 1]}) · ${nSessions} trading session${nSessions === 1 ? "" : "s"} · last run ${fmtTime(data.status.run_time)}`;

  const UP = css("--up"), DOWN = css("--down"), GRID = css("--grid");
  const signColor = v => (v >= 0 ? UP : DOWN);
  const STYLES = ["circle", "triangle", "rect", "rectRot", "star"];
  // Lines are colored by sector (5 fixed hues); stocks within a sector differ by marker shape.
  const look = new Map();
  for (const sector of SECTORS) {
    stocks.filter(s => s.sector === sector).forEach((s, i) => look.set(s.item_id, { color: sectorColor(sector), point: STYLES[i % STYLES.length], dash: i >= STYLES.length ? [5, 4] : [] }));
  }
  stocks.forEach(s => look.has(s.item_id) || look.set(s.item_id, { color: css("--text-2"), point: "circle", dash: [] }));

  const axisPct = { ticks: { callback: v => v + "%" }, grid: { color: GRID } };
  const hbar = (canvas, labels, values, opts = {}) => new Chart(canvas, {
    type: "bar",
    data: { labels, datasets: [{ data: values, backgroundColor: opts.colors || values.map(signColor), borderRadius: 4, borderSkipped: "start", barPercentage: 0.8, categoryPercentage: 0.9 }] },
    options: {
      indexAxis: opts.vertical ? "x" : "y",
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: opts.tooltip || (c => pct(c.raw)) } } },
      scales: opts.vertical ? { y: opts.yAxis || axisPct, x: { grid: { display: false } } } : { x: opts.xAxis || axisPct, y: { grid: { display: false } } },
    },
  });

  /* ---------- explorer: any numeric value over the run dates ---------- */
  const METRICS = [
    { key: "price", label: "Price ($)", fmt: money },
    { key: "indexed", label: "Price indexed to 100 at first run", fmt: v => v.toFixed(2) },
    { key: "daily_change_pct", label: "Daily % change", fmt: v => pct(v) },
    { key: "daily_change", label: "Daily $ change", fmt: money },
    { key: "previous_close", label: "Previous close ($)", fmt: money },
    { key: "volume", label: "Volume (shares)", fmt: int },
    { key: "day_high", label: "Day high ($)", fmt: money },
    { key: "day_low", label: "Day low ($)", fmt: money },
  ];
  METRICS.forEach(m => $("metric").insertAdjacentHTML("beforeend", `<option value="${m.key}">${m.label}</option>`));
  // indexed view by default: raw prices differ ~30x between stocks and flatten each other
  $("metric").value = "indexed";
  const PICK_KEY = "smt.trends.picked.v1";
  let picked;
  try { picked = new Set(JSON.parse(localStorage.getItem(PICK_KEY))); } catch { picked = null; }
  if (!picked || !picked.size) picked = new Set(["AAPL", "NVDA", "JPM", "LLY", "XOM"].filter(t => look.has(t)));

  $("picker").innerHTML = SECTORS.filter(sec => stocks.some(s => s.sector === sec)).map(sec => `
    <div class="grp"><span class="grp-name">${esc(sec)}</span>
    ${stocks.filter(s => s.sector === sec).map(s => `<button type="button" class="tk-toggle" style="--c:${sectorColor(sec)}" data-id="${esc(s.item_id)}" aria-pressed="${picked.has(s.item_id)}" title="${esc(s.item)}">${esc(s.item_id)}</button>`).join("")}
    </div>`).join("");
  const syncPicker = () => $("picker").querySelectorAll(".tk-toggle").forEach(b => b.setAttribute("aria-pressed", String(picked.has(b.dataset.id))));

  const byItemDate = new Map(rows.map(r => [r.item_id + "|" + r.date, r]));
  let explore;
  function drawExplorer() {
    localStorage.setItem(PICK_KEY, JSON.stringify([...picked]));
    const metric = METRICS.find(m => m.key === $("metric").value) || METRICS[0];
    const datasets = stocks.filter(s => picked.has(s.item_id)).map(s => {
      const L = look.get(s.item_id);
      const values = dates.map(d => {
        const r = byItemDate.get(s.item_id + "|" + d);
        if (!r) return null;
        if (metric.key === "indexed") return r.price !== null && s.first_price ? r.price / s.first_price * 100 : null;
        return r[metric.key];
      });
      return { label: s.item_id, data: values, borderColor: L.color, backgroundColor: L.color, pointStyle: L.point, borderDash: L.dash,
               borderWidth: 2, pointRadius: 3.5, pointHoverRadius: 6, pointBorderColor: css("--surface"), pointBorderWidth: 1.5, spanGaps: false, tension: 0.25 };
    });
    if (explore) explore.destroy();
    explore = new Chart($("explore-chart"), {
      type: "line",
      data: { labels: dates, datasets },
      options: {
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { usePointStyle: true } },
                   tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.raw === null ? "—" : metric.fmt(c.raw)}` } } },
        scales: { y: { grid: { color: GRID }, ticks: { callback: v => metric.key === "volume" ? compact(v) : metric.key.includes("pct") ? v + "%" : v } },
                  x: { grid: { display: false } } },
      },
    });
    $("explore-note").textContent = `${datasets.length} of ${stocks.length} stocks · colored by sector, marker shape tells stocks apart` +
      (dates.length < 2 ? " · one run so far, so each line is a single point" : "");
  }
  $("picker").addEventListener("click", e => {
    const b = e.target.closest(".tk-toggle"); if (!b) return;
    picked.has(b.dataset.id) ? picked.delete(b.dataset.id) : picked.add(b.dataset.id);
    syncPicker(); drawExplorer();
  });
  $("metric").addEventListener("change", drawExplorer);
  $("pick-all").addEventListener("click", () => { stocks.forEach(s => picked.add(s.item_id)); syncPicker(); drawExplorer(); });
  $("pick-none").addEventListener("click", () => { picked.clear(); syncPicker(); drawExplorer(); });
  drawExplorer();

  /* ---------- findings ---------- */
  const findings = [];
  const TOC = { f1: "Biggest movers", f2: "Sectors", f3: "Volatility", f4: "Since first run", f5: "Breadth" };
  // big = { value, label, dir } : the headline number shown beside the finding
  const section = (id, heading, body, how, tall, big) => findings.push(`
    <section class="card finding" id="${id}">
      <div>
        <div class="num-tag">Finding ${id.slice(1)} · ${TOC[id]}</div>
        <h2>${heading}</h2>
        ${big ? `<div class="big ${big.dir || ""}">${big.value}</div><div class="big-label">${big.label}</div>` : ""}
        ${body}
        <p class="how"><strong>How it's computed:</strong> ${how}</p>
      </div>
      <div class="chart-box" ${tall ? `style="height:${tall}px"` : ""}><canvas id="${id}-chart"></canvas></div>
    </section>`);
  const dirOf = v => (v > 0 ? "up" : v < 0 ? "down" : "");
  const name = s => `${esc(s.item_id)} (${esc(s.item)})`;
  const h = Math.max(300, stocks.length * 24 + 40);

  // 1. biggest single-day movers
  const movers = stocks.filter(s => s.biggest).sort((a, b) => Math.abs(b.biggest.daily_change_pct) - Math.abs(a.biggest.daily_change_pct) || a.item_id.localeCompare(b.item_id));
  if (movers.length) {
    const m = movers[0], b = m.biggest;
    const top3 = movers.slice(0, 3).map(s => `${esc(s.item_id)} ${pct(s.biggest.daily_change_pct)} on ${s.biggest.session_date || s.biggest.date}`).join(", ");
    section("f1", `${name(m)} had the biggest single-day move: ${pct(b.daily_change_pct)}`,
      `<p>Across ${nSessions} trading session${nSessions === 1 ? "" : "s"} in the history, ${name(m)} moved ${pct(b.daily_change_pct)} in the session of ${b.session_date || b.date}, from ${money(b.previous_close)} to ${money(b.price)}. The three largest single-day moves were ${top3}. The chart shows each stock's largest move, signed, sorted by size.</p>`,
      `for each stock, take every trading session's <code>daily_change_pct</code> from history.csv (one row per <code>session_date</code>), and keep the one with the largest absolute value. <code>daily_change_pct = (price − previous_close) / previous_close × 100</code>. Stocks are ranked by <code>abs(daily_change_pct)</code>.`, h,
      { value: `${arrow(b.daily_change_pct)}${Math.abs(b.daily_change_pct).toFixed(2)}%`, label: `${esc(m.item_id)} on ${b.session_date || b.date}`, dir: dirOf(b.daily_change_pct) });
  }

  // 2. sector performance
  const sectors = A.sectorPerformance(stocks);
  if (sectors.length) {
    const best = sectors[0], worst = sectors[sectors.length - 1];
    section("f2", sectors.length > 1 ? `${esc(best.sector)} led the sectors (${pct(best.avg_return)}); ${esc(worst.sector)} trailed (${pct(worst.avg_return)})` : `${esc(best.sector)} returned ${pct(best.avg_return)}`,
      `<p>Averaging each stock's compounded return over the ${nSessions} tracked session${nSessions === 1 ? "" : "s"}: ${sectors.map(s => `<strong>${esc(s.sector)}</strong> ${pct(s.avg_return)} (${s.stocks.length} stock${s.stocks.length === 1 ? "" : "s"}: ${s.stocks.join(", ")})`).join("; ")}. The gap between the best and worst sector is ${(best.avg_return - worst.avg_return).toFixed(2)} percentage points.</p>`,
      `for each stock, compound its session returns: <code>(∏(1 + daily_change_pct/100) − 1) × 100</code>. That covers from the close before the first tracked session to the latest price. A sector's figure is the simple (equal-weight) average of its stocks' returns.`, 0,
      { value: `${(best.avg_return - worst.avg_return).toFixed(2)} pts`, label: `gap between ${esc(best.sector)} and ${esc(worst.sector)}` });
  }

  // 3. volatility
  const vol = stocks.filter(s => s.volatility !== null).sort((a, b) => b.volatility - a.volatility || a.item_id.localeCompare(b.item_id));
  if (vol.length) {
    const hi = vol.slice(0, 3), lo = vol.slice(-3).reverse();
    section("f3", `${name(vol[0])} is the most volatile (σ ${vol[0].volatility.toFixed(2)}%); ${name(vol[vol.length - 1])} the steadiest (σ ${vol[vol.length - 1].volatility.toFixed(2)}%)`,
      `<p>Most volatile: ${hi.map(s => `${esc(s.item_id)} ${s.volatility.toFixed(2)}%`).join(", ")}. Least volatile: ${lo.map(s => `${esc(s.item_id)} ${s.volatility.toFixed(2)}%`).join(", ")}. The most volatile stock swings ${(vol[0].volatility / vol[vol.length - 1].volatility).toFixed(1)}× as much as the steadiest. Based on ${nSessions} sessions, so these estimates firm up as the history grows.</p>`,
      `the sample standard deviation of each stock's <code>daily_change_pct</code> across its trading sessions: <code>σ = √(Σ(x − mean)² / (n − 1))</code>. It needs at least two sessions per stock.`, h,
      { value: `${(vol[0].volatility / vol[vol.length - 1].volatility).toFixed(1)}×`, label: `${esc(vol[0].item_id)}'s daily swings vs. ${esc(vol[vol.length - 1].item_id)}'s` });
  } else {
    section("f3", `Volatility needs two trading sessions; the history has ${nSessions} so far`,
      `<p>Volatility is the standard deviation of a stock's daily % changes, and a standard deviation needs at least two values. This section fills in automatically once the history holds a second trading session. Until then, the chart shows each stock's only daily move.</p>`,
      `the sample standard deviation of each stock's <code>daily_change_pct</code> across its sessions, <code>σ = √(Σ(x − mean)² / (n − 1))</code>, computed when n ≥ 2.`, h,
      { value: `${nSessions} / 2`, label: "trading sessions in the history so far" });
  }

  // 4. performance since first run
  const since = stocks.filter(s => s.since_first !== null).sort((a, b) => b.since_first - a.since_first || a.item_id.localeCompare(b.item_id));
  if (since.length) {
    const w = since[0], l = since[since.length - 1];
    const one = dates.length < 2;
    section("f4", one ? `Performance since the first run starts at 0%: the first run was ${dates[0]}` : `Since the first run, ${name(w)} gained the most (${pct(w.since_first)}); ${name(l)} lost the most (${pct(l.since_first)})`,
      one ? `<p>Every stock has a single price so far, so the change since the first run is 0% for all of them. This section updates as soon as a second run is in history.csv.</p>`
          : `<p>From the first run (${w.first_date}) to the latest (${w.last_date}): ${name(w)} went ${money(w.first_price)} → ${money(w.last_price)} (${pct(w.since_first)}), and ${name(l)} went ${money(l.first_price)} → ${money(l.last_price)} (${pct(l.since_first)}). ${since.filter(s => s.since_first > 0).length} of ${since.length} stocks are up since the first run, and the average change is ${pct(A.mean(since.map(s => s.since_first)))}.</p>`,
      `for each stock, <code>(latest_price − first_price) / first_price × 100</code>, where <code>first_price</code> is its price on the earliest date in history.csv and <code>latest_price</code> is its price on the latest date.`, h,
      one ? { value: "0.00%", label: `first run ${dates[0]}` } : { value: pct(w.since_first), label: `${esc(w.item_id)}, best since ${w.first_date}`, dir: dirOf(w.since_first) });
  }

  // 5. market breadth
  const br = A.breadth(rows);
  if (br.length) {
    const greenDays = br.filter(d => d.up > d.down).length;
    const last = br[br.length - 1];
    section("f5", `More stocks rose than fell in ${greenDays} of ${br.length} session${br.length === 1 ? "" : "s"}`,
      `<p>In the latest session (${last.date}) ${last.up} stocks rose and ${last.down} fell, and the average move was ${pct(last.avg)}. ${br.length > 1 ? `The broadest up-day was ${br.slice().sort((a, b) => b.up - a.up)[0].date} with ${Math.max(...br.map(d => d.up))} stocks rising.` : ""}</p>`,
      `for each trading session (<code>session_date</code>), count the stocks whose <code>daily_change_pct</code> is above 0 (up) and below 0 (down). The average move is the mean of that session's <code>daily_change_pct</code> values.`, 0,
      { value: `${greenDays} / ${br.length}`, label: "sessions with more gainers than losers" });
  }
  $("findings").innerHTML = findings.join("");
  $("toc").innerHTML = `<a href="#explore">Explore</a>` + Object.entries(TOC).filter(([id]) => document.getElementById(id)).map(([id, t]) => `<a href="#${id}">${t}</a>`).join("") + `<a href="#stats-card">Statistics</a>`;

  // charts for the findings
  if (movers.length) hbar($("f1-chart"), movers.map(s => s.item_id), movers.map(s => s.biggest.daily_change_pct),
    { tooltip: c => { const s = movers[c.dataIndex]; return `${s.item}: ${pct(s.biggest.daily_change_pct)} on ${s.biggest.session_date}`; } });
  if (sectors.length) hbar($("f2-chart"), sectors.map(s => s.sector), sectors.map(s => s.avg_return),
    { vertical: true, colors: sectors.map(s => sectorColor(s.sector)), tooltip: c => `${pct(c.raw)} · ${sectors[c.dataIndex].stocks.join(", ")}` });
  if (vol.length) hbar($("f3-chart"), vol.map(s => s.item_id), vol.map(s => s.volatility),
    { colors: vol.map(s => sectorColor(s.sector)), tooltip: c => `σ ${c.raw.toFixed(2)}% over ${vol[c.dataIndex].sessions} sessions`, xAxis: { ...axisPct, beginAtZero: true } });
  else {
    const only = stocks.filter(s => s.mean_pct !== null).sort((a, b) => b.mean_pct - a.mean_pct);
    hbar($("f3-chart"), only.map(s => s.item_id), only.map(s => s.mean_pct));
  }
  if (since.length) hbar($("f4-chart"), since.map(s => s.item_id), since.map(s => s.since_first),
    { tooltip: c => { const s = since[c.dataIndex]; return `${s.item}: ${money(s.first_price)} → ${money(s.last_price)} (${pct(s.since_first)})`; } });
  if (br.length) new Chart($("f5-chart"), {
    type: "bar",
    data: { labels: br.map(d => d.date), datasets: [
      { label: "Stocks up", data: br.map(d => d.up), backgroundColor: UP, borderRadius: 4 },
      { label: "Stocks down", data: br.map(d => -d.down), backgroundColor: DOWN, borderRadius: 4 }] },
    options: { plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label}: ${Math.abs(c.raw)}` } } },
      scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, grid: { color: GRID }, ticks: { callback: v => Math.abs(v) } } } },
  });

  /* ---------- per-stock statistics table ---------- */
  $("stats").innerHTML = `<thead><tr><th>Stock</th><th class="num">Sessions</th><th class="num">Avg daily</th><th class="num">Median daily</th>
    <th class="num">Best day</th><th class="num">Worst day</th><th class="num">Up / down days</th><th class="num">Volatility σ</th>
    <th class="num">Avg volume</th><th class="num">Price range</th><th class="num">Since first run</th></tr></thead><tbody>` +
    stocks.map(s => `<tr><td>${stockCell(s)}</td>
      <td class="num">${s.sessions}</td><td class="num">${pct(s.mean_pct)}</td><td class="num">${pct(s.median_pct)}</td>
      <td class="num up">${s.best ? pct(s.best.daily_change_pct) : "—"}</td><td class="num down">${s.worst ? pct(s.worst.daily_change_pct) : "—"}</td>
      <td class="num">${s.up_days} / ${s.down_days}</td><td class="num">${s.volatility === null ? "—" : s.volatility.toFixed(2) + "%"}</td>
      <td class="num">${compact(s.avg_volume)}</td><td class="num">${money(s.min_price)} – ${money(s.max_price)}</td>
      <td class="num">${pct(s.since_first)}</td></tr>`).join("") + "</tbody>";
})();
