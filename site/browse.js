/* Browse page: search, filters, sort by every numeric column, and a starred shortlist
   saved in localStorage so it survives reloads. */
(async function () {
  "use strict";
  const { loadData, latestView, SECTORS, money, signedMoney, pct, int, compact, esc, fmtTime, sectorColor, showError,
          priceSeries, sparkline, pill, stockCell } = ST;
  const STAR_KEY = "smt.shortlist.v1";
  const STATE_KEY = "smt.browse.v2";
  const $ = id => document.getElementById(id);

  // every numeric column, sortable up and down
  const COLS = [
    { key: "price", label: "Price" },
    { key: "previous_close", label: "Prev. close" },
    { key: "daily_change", label: "$ change" },
    { key: "daily_change_pct", label: "% change" },
    { key: "volume", label: "Volume" },
    { key: "day_low", label: "Day low" },
    { key: "day_high", label: "Day high" },
  ];
  const label = k => COLS.find(c => c.key === k).label;

  const loadStars = () => { try { return new Set(JSON.parse(localStorage.getItem(STAR_KEY) || "[]")); } catch { return new Set(); } };
  const saveStars = s => localStorage.setItem(STAR_KEY, JSON.stringify([...s].sort()));
  let stars = loadStars();

  let data;
  try { data = await loadData(); } catch (e) { showError($("root"), e); $("asof").textContent = ""; return; }
  const { latestDate, items } = latestView(data.rows);
  const series = priceSeries(data.rows);
  $("asof").textContent = `${items.length} stocks · latest values from the ${latestDate} run · last run ${fmtTime(data.status.run_time)}`;

  const sectors = SECTORS.filter(s => items.some(r => r.sector === s));
  $("f-sector").innerHTML = `<button type="button" class="chip-btn" data-v="">All sectors</button>` +
    sectors.map(s => `<button type="button" class="chip-btn" data-v="${esc(s)}"><span class="dot" style="background:${sectorColor(s)}"></span>${esc(s)} <span class="muted">${items.filter(r => r.sector === s).length}</span></button>`).join("");
  COLS.forEach(c => $("sort-col").insertAdjacentHTML("beforeend", `<option value="${c.key}">${c.label}</option>`));

  const defaults = { q: "", sector: "", move: "", min: "", starred: false, sort: "daily_change_pct", desc: true };
  let state = { ...defaults };
  try { state = { ...defaults, ...JSON.parse(sessionStorage.getItem(STATE_KEY) || "{}") }; } catch { /* ignore */ }

  function syncControls() {
    $("q").value = state.q; $("f-min").value = state.min; $("f-starred").checked = state.starred; $("sort-col").value = state.sort;
    $("sort-dir").textContent = state.desc ? "↓ High to low" : "↑ Low to high";
    $("f-sector").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === state.sector)));
    $("f-move").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === state.move)));
  }

  const th = (key, text = label(key)) =>
    `<span class="sortable-label" data-key="${key}">${text}<span class="arrow">${state.sort === key ? (state.desc ? "▼" : "▲") : "↕"}</span></span>`;
  const sortTh = (key, extra = "") =>
    `<th class="num sortable ${state.sort === key ? "sorted" : ""} ${extra}" data-key="${key}" title="Sort by ${label(key)}">${label(key)}<span class="arrow">${state.sort === key ? (state.desc ? "▼" : "▲") : "↕"}</span></th>`;

  function rangeCell(r) {
    if (r.day_low === null || r.day_high === null || r.price === null) return `<td class="num muted">—</td>`;
    const span = r.day_high - r.day_low || 1;
    const at = Math.min(Math.max((r.price - r.day_low) / span, 0), 1) * 100;
    return `<td><div class="range" title="Day low ${money(r.day_low)} · price ${money(r.price)} · day high ${money(r.day_high)}">
      <div class="track"><span class="mark" style="left:${at}%"></span></div>
      <div class="ends"><span>${money(r.day_low)}</span><span>${money(r.day_high)}</span></div></div></td>`;
  }

  function render() {
    sessionStorage.setItem(STATE_KEY, JSON.stringify(state));
    const q = state.q.trim().toLowerCase();
    const min = state.min === "" ? null : Number(state.min);
    let list = items.filter(r =>
      (!q || r.item.toLowerCase().includes(q) || r.item_id.toLowerCase().includes(q)) &&
      (!state.sector || r.sector === state.sector) &&
      (!state.move || (state.move === "up" ? r.daily_change_pct > 0 : r.daily_change_pct < 0)) &&
      (min === null || (r.price !== null && r.price >= min)) &&
      (!state.starred || stars.has(r.item_id)));
    // missing values always sort last, whichever direction
    list.sort((a, b) => {
      const x = a[state.sort], y = b[state.sort];
      if (x === null && y === null) return a.item_id.localeCompare(b.item_id);
      if (x === null) return 1;
      if (y === null) return -1;
      return (state.desc ? y - x : x - y) || a.item_id.localeCompare(b.item_id);
    });

    const rangeSorted = state.sort === "day_low" || state.sort === "day_high";
    const head = `<thead><tr><th aria-label="Star"></th><th>Stock</th><th>Sector</th>
      ${sortTh("price")}${sortTh("previous_close")}${sortTh("daily_change")}${sortTh("daily_change_pct")}<th>Trend</th>${sortTh("volume")}
      <th class="sortable ${rangeSorted ? "sorted" : ""}">Day range: ${th("day_low", "low")} · ${th("day_high", "high")}</th></tr></thead>`;
    const body = list.map(r => `<tr>
      <td><button class="star ${stars.has(r.item_id) ? "on" : ""}" data-id="${esc(r.item_id)}" aria-pressed="${stars.has(r.item_id)}" aria-label="Star ${esc(r.item_id)}">${stars.has(r.item_id) ? "★" : "☆"}</button></td>
      <td>${stockCell(r)}</td>
      <td><span class="badge"><span class="dot" style="background:${sectorColor(r.sector)}"></span>${esc(r.sector)}</span></td>
      <td class="num"><strong>${money(r.price)}</strong></td>
      <td class="num">${money(r.previous_close)}</td>
      <td class="num chg ${r.daily_change > 0 ? "up" : r.daily_change < 0 ? "down" : ""}">${signedMoney(r.daily_change)}</td>
      <td class="num">${pill(r.daily_change_pct)}</td>
      <td>${sparkline(series.get(r.item_id))}</td>
      <td class="num" title="${int(r.volume)} shares">${compact(r.volume)}</td>
      ${rangeCell(r)}
    </tr>`).join("") || `<tr><td colspan="10" class="muted" style="text-align:center;padding:28px">No stocks match these filters. <button class="btn" type="button" data-reset>Reset filters</button></td></tr>`;
    $("table").innerHTML = head + "<tbody>" + body + "</tbody>";
    $("count").textContent = `Showing ${list.length} of ${items.length} stocks · sorted by ${label(state.sort)}, ${state.desc ? "high to low" : "low to high"}`;
    renderShortlist();
  }

  function renderShortlist() {
    const starred = items.filter(r => stars.has(r.item_id));
    $("shortlist").innerHTML = starred.length
      ? starred.map(r => `<div class="sl-card"><span class="ticker">${esc(r.item_id)}</span><strong>${money(r.price)}</strong>${pill(r.daily_change_pct)}${sparkline(series.get(r.item_id), { w: 60, h: 22, cls: "" })}
          <button class="star on" data-id="${esc(r.item_id)}" aria-label="Remove ${esc(r.item_id)} from shortlist" title="Remove">★</button></div>`).join("")
      : `<span class="muted">Click ☆ next to a stock to add it here.</span>`;
  }

  function toggleStar(id) {
    stars.has(id) ? stars.delete(id) : stars.add(id);
    saveStars(stars); render();
  }
  function setSort(key) {
    state.desc = state.sort === key ? !state.desc : true;
    state.sort = key; syncControls(); render();
  }
  const reset = () => { state = { ...defaults }; syncControls(); render(); };

  $("table").addEventListener("click", e => {
    const star = e.target.closest(".star");
    if (star) return toggleStar(star.dataset.id);
    if (e.target.closest("[data-reset]")) return reset();
    const s = e.target.closest("[data-key]");
    if (s) setSort(s.dataset.key);
  });
  $("shortlist").addEventListener("click", e => { const s = e.target.closest(".star"); if (s) toggleStar(s.dataset.id); });
  $("q").addEventListener("input", e => { state.q = e.target.value; render(); });
  $("f-sector").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { state.sector = b.dataset.v; syncControls(); render(); } });
  $("f-move").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { state.move = b.dataset.v; syncControls(); render(); } });
  $("f-min").addEventListener("input", e => { state.min = e.target.value; render(); });
  $("f-starred").addEventListener("change", e => { state.starred = e.target.checked; render(); });
  $("sort-col").addEventListener("change", e => { state.sort = e.target.value; syncControls(); render(); });
  $("sort-dir").addEventListener("click", () => { state.desc = !state.desc; syncControls(); render(); });
  $("reset").addEventListener("click", reset);
  // keep the shortlist in sync if it changes in another tab
  window.addEventListener("storage", e => { if (e.key === STAR_KEY) { stars = loadStars(); render(); } });

  syncControls();
  render();
})();
