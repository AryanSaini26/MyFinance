// Keep choices in this workspace. Chart selection and order state are independent
// from filtering the strip. Never fetch a book for a watchlist entry.
import { names, isStock } from "./ledger.mjs";
import { coin, assetLinks } from "./studio.mjs?v=40";

const star = '<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" fill="none"><path d="m12 2.8 3 6 6.6 1-4.8 4.6 1.1 6.6-5.9-3.1L6.1 21l1.1-6.6-4.8-4.6 6.6-1z"/></svg>';
const $ = id => document.getElementById(id);

export function watchlist(state, symbol, period, refresh, initial) {
  const saved = state.pins;
  const strip = $("instruments");
  strip.dataset.key = initial.join("-");
  const note = document.createElement("p");
  note.id = "watchNote";
  strip.after(note);
  const controls = $("watchControls");
  const pin = $("pinAsset");
  pin.innerHTML = star;
  pin.hidden = controls.hidden = false;
  controls.innerHTML = `<button id="watchFilter" aria-label="Watchlist" title="Watchlist" aria-controls="instruments">${star}Watchlist <span></span></button>
    <button id="editWatch" aria-haspopup="dialog" aria-label="Edit watchlist" title="Edit watchlist">
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h11M4 12h7M4 18h7M18 12v8m-4-4h8"/></svg>
    </button>
    <dialog id="watchDialog" aria-labelledby="watchTitle">
      <form method="dialog">
        <h2 id="watchTitle">Watchlist</h2>
        <p>Choose paper markets to follow in this tab. Reloading or switching accounts clears your list.</p>
        ${[false, true].map(stock => `<fieldset><legend>${stock ? "Equity perpetuals" : "Crypto"}</legend>
        ${Object.keys(names).filter(s => isStock(s) === stock).map(s =>
          `<label>${coin(s)}<b>${s}</b><input type="checkbox" name="asset" value="${s}"></label>`).join("")}</fieldset>`).join("")}
        <footer><button type="button" id="cancelWatch">Cancel</button><button class="primary" type="submit">Apply</button></footer>
      </form>
    </dialog>`;
  const filter = $("watchFilter"), dialog = $("watchDialog");
  const all = Object.keys(names).filter(s => isStock(s) === isStock(symbol));

  function render() {
    const watching = state.watching && saved.size > 0;
    state.watching = watching;
    const active = saved.has(symbol);
    pin.setAttribute("aria-pressed", String(active));
    pin.title = (active ? "Remove " : "Add ") + symbol + (active ? " from " : " to ") + "watchlist";
    pin.setAttribute("aria-label", symbol + " on watchlist");
    filter.setAttribute("aria-pressed", String(watching));
    filter.querySelector("span").textContent = saved.size || "";
    const symbols = watching ? Array.from(saved) : all;
    const contracts = watching ? symbols.filter(isStock) : [];
    note.hidden = !contracts.length;
    note.textContent = contracts.length ? "Equity perpetuals in watchlist · " + contracts.join(", ") : "";
    // Reuse in-flight sparklines if only the star changed.
    const key = symbols.join("-");
    if (strip.dataset.key === key) return;
    strip.dataset.key = key;
    strip.style.setProperty("--columns", Math.min(5, symbols.length));
    strip.innerHTML = assetLinks(symbols, symbol, period);
    refresh();
  }
  pin.onclick = () => {
    if (saved.has(symbol)) saved.delete(symbol);
    else saved.add(symbol);
    render();
  };
  const openList = () => {
    for (const input of dialog.querySelectorAll("input")) input.checked = saved.has(input.value);
    dialog.showModal();
  };
  filter.onclick = () => {
    if (!saved.size) return openList();
    state.watching = !state.watching;
    render();
  };
  $("editWatch").onclick = openList;
  $("cancelWatch").onclick = () => dialog.close();
  dialog.querySelector("form").onsubmit = e => {
    e.preventDefault();
    saved.clear();
    for (const value of new FormData(e.currentTarget).getAll("asset")) {
      if (Object.hasOwn(names, value)) saved.add(value);
    }
    state.watching = !!saved.size;
    dialog.close();
    render();
  };
  for (const link of document.querySelectorAll(".switches a")) {
    link.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      state.watching = false;
      if (link.hash === location.hash) render();
    });
  }
  render();
}
