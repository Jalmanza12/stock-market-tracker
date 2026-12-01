/* Browse page: search, filters, sort by every numeric column, and a starred shortlist
   saved in localStorage so it survives reloads. */
(async function () {
  "use strict";
  const { loadData, latestView, SECTORS, money, signedMoney, pct, int, esc, fmtTime, changeCell, sectorColor, showError } = ST;
  const STAR_KEY = "smt.shortlist.v1";
  const STATE_KEY = "smt.browse.v1";

  // every numeric column, with its label and formatter
  const COLS = [
    { key: "price", label: "Price", fmt: money },
    { key: "previous_close", label: "Prev. close", fmt: money },
    { key: "daily_change", label: "$ chg", change: v => signedMoney(v).replace(/^[+−]/, "") },
    { key: "daily_change_pct", label: "% chg", change: v => pct(Math.abs(v)).replace("+", "") },
    { key: "volume", label: "Volume", fmt: int },
    { key: "day_high", label: "Day high", fmt: money },
    { key: "day_low", label: "Day low", fmt: money },
  ];

  const loadStars = () => { try { return new Set(JSON.parse(localStorage.getItem(STAR_KEY) || "[]")); } catch { return new Set(); } };
  const saveStars = s => localStorage.setItem(STAR_KEY, JSON.stringify([...s].sort()));
  let stars = loadStars();

  let data;
  try { data = await loadData(); } catch (e) { showError(document.getElementById("root"), e); document.getElementById("asof").textContent = ""; return; }
  const { latestDate, items } = latestView(data.rows);
  document.getElementById("asof").textContent =
    `${items.length} stocks · latest values from the ${latestDate} run · last run ${fmtTime(data.status.run_time)}`;

  const $ = id => document.getElementById(id);
  const sectorSel = $("f-sector");
  [...new Set([...SECTORS, ...items.map(r => r.sector)])].filter(s => items.some(r => r.sector === s))
    .forEach(s => sectorSel.insertAdjacentHTML("beforeend", `<option>${esc(s)}</option>`));
  COLS.forEach(c => $("sort-col").insertAdjacentHTML("beforeend", `<option value="${c.key}">${c.label}</option>`));

  const defaults = { q: "", sector: "", move: "", min: "", starred: false, sort: "daily_change_pct", desc: true };
  let state = { ...defaults };
  try { state = { ...defaults, ...JSON.parse(sessionStorage.getItem(STATE_KEY) || "{}") }; } catch { /* ignore */ }

  function syncControls() {
    $("q").value = state.q; sectorSel.value = state.sector; $("f-move").value = state.move;
    $("f-min").value = state.min; $("f-starred").checked = state.starred; $("sort-col").value = state.sort;
    $("sort-dir").textContent = state.desc ? "↓ High to low" : "↑ Low to high";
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

    const head = `<thead><tr><th aria-label="Star"></th><th>Stock</th><th>Sector</th>` +
      COLS.map(c => `<th class="num sortable ${state.sort === c.key ? "sorted" : ""}" data-key="${c.key}" title="Sort by ${c.label}">${c.label}<span class="arrow">${state.sort === c.key ? (state.desc ? "▼" : "▲") : "↕"}</span></th>`).join("") +
      `</tr></thead>`;
    const body = list.map(r => `<tr>
      <td><button class="star ${stars.has(r.item_id) ? "on" : ""}" data-id="${esc(r.item_id)}" aria-pressed="${stars.has(r.item_id)}" aria-label="Star ${esc(r.item_id)}">${stars.has(r.item_id) ? "★" : "☆"}</button></td>
      <td><span class="ticker">${esc(r.item_id)}</span> <span class="muted">${esc(r.item)}</span></td>
      <td><span class="badge"><span class="dot" style="background:${sectorColor(r.sector)}"></span>${esc(r.sector)}</span></td>
      ${COLS.map(c => c.change ? changeCell(r[c.key], c.change) : `<td class="num">${c.fmt(r[c.key])}</td>`).join("")}
    </tr>`).join("") || `<tr><td colspan="${COLS.length + 3}" class="muted">No stocks match these filters.</td></tr>`;
    $("table").innerHTML = head + "<tbody>" + body + "</tbody>";
    $("count").textContent = `Showing ${list.length} of ${items.length} stocks · sorted by ${COLS.find(c => c.key === state.sort).label}, ${state.desc ? "high to low" : "low to high"}`;
    renderShortlist();
  }

  function renderShortlist() {
    const starred = items.filter(r => stars.has(r.item_id));
    $("shortlist").innerHTML = starred.length
      ? starred.map(r => `<span class="chip"><strong>${esc(r.item_id)}</strong> ${money(r.price)} <span class="${r.daily_change_pct > 0 ? "up" : r.daily_change_pct < 0 ? "down" : ""}">${pct(r.daily_change_pct)}</span></span>`).join("")
      : `<span class="muted">Click ☆ next to a stock to add it. Your shortlist is saved in this browser and stays after a reload.</span>`;
  }

  $("table").addEventListener("click", e => {
    const star = e.target.closest(".star");
    if (star) {
      const id = star.dataset.id;
      stars.has(id) ? stars.delete(id) : stars.add(id);
      saveStars(stars); render(); return;
    }
    const th = e.target.closest("th.sortable");
    if (th) {
      state.desc = state.sort === th.dataset.key ? !state.desc : true;
      state.sort = th.dataset.key; syncControls(); render();
    }
  });
  $("q").addEventListener("input", e => { state.q = e.target.value; render(); });
  sectorSel.addEventListener("change", e => { state.sector = e.target.value; render(); });
  $("f-move").addEventListener("change", e => { state.move = e.target.value; render(); });
  $("f-min").addEventListener("input", e => { state.min = e.target.value; render(); });
  $("f-starred").addEventListener("change", e => { state.starred = e.target.checked; render(); });
  $("sort-col").addEventListener("change", e => { state.sort = e.target.value; render(); });
  $("sort-dir").addEventListener("click", () => { state.desc = !state.desc; syncControls(); render(); });
  $("reset").addEventListener("click", () => { state = { ...defaults }; syncControls(); render(); });
  // keep the shortlist in sync if it changes in another tab
  window.addEventListener("storage", e => { if (e.key === STAR_KEY) { stars = loadStars(); render(); } });

  syncControls();
  render();
})();
