import { ledger, storageKey } from "./holdings.mjs";
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const extendsBook = (a, b) =>
  a.length >= b.length && b.every((e, i) => equal(e, a[i]));
export function relation(local, remote) {
  if (equal(local, remote)) return "same";
  if (extendsBook(local, remote)) return "ahead";
  if (extendsBook(remote, local)) return "behind";
  return "fork";
}
const cash = (n) =>
  (n / 100).toLocaleString("en-CA", { style: "currency", currency: "USD" });
export function mountHistory(isPrivate, desk) {
  const panel = document.createElement("section");
  panel.id = "hist";
  panel.innerHTML =
    '<details><summary>Practice history</summary><p>USD · Local to this browser. Export a copy for another device. Only the fractional book can be restored. Equity fills are a read-only record.</p><select aria-label="History book" id="hist-book"><option value="fractional">Crypto &amp; metals</option><option value="current">Current equity desk</option></select><div id="hist-actions"><button id="hist-show">Review</button><button id="hist-export">Export</button><button id="hist-import">Import</button></div><input type="file" hidden accept=".json" id="hist-file"/><div id="hist-private" hidden><p>Private account · Save on this device, then check on the other. Sync is manual. Save only your own practice data.</p><button id="hist-push">Save online</button> <button id="hist-get">Check online</button><button id="hist-pull" hidden>Load saved trades</button> <button id="hist-delete" hidden>Clear online</button></div><p id="hist-note" role="status"></p><div id="hist-lines"></div></details>';
  document.getElementById("iv-lab").after(panel);
  const $ = (id) => document.getElementById("hist-" + id),
    note = (t) => ($("note").textContent = t),
    read = () => JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  const fractional = () => $("book").value === "fractional";
  const local = () =>
    fractional() ? { book: "fractional", rows: read() } : desk();
  $("private").hidden = !isPrivate;
  let selected = null,
    generation = 0;
  function clear() {
    generation++;
    selected = null;
    $("pull").hidden = $("delete").hidden = true;
    $("import").hidden = !fractional();
    $("lines").replaceChildren();
    note("");
  }
  function show({ book, rows }, which) {
    const list =
      book === "fractional"
        ? ledger(rows).rows.map((r) => ({
            time: r.at,
            side: r.buy ? "Buy" : "Sell",
            symbol: r.s,
            amount: r.total,
          }))
        : rows.map((r) => ({ ...r, amount: r.price * r.qty }));
    note(
      which +
        " · " +
        book +
        " · " +
        list.length +
        " fills" +
        (list.length > 30 ? " · Latest 30 below" : ""),
    );
    $("lines").replaceChildren(
      ...list
        .slice(-30)
        .reverse()
        .map((r) => {
          const row = document.createElement("p");
          row.textContent =
            new Date(r.time).toISOString().slice(0, 10) +
            " · " +
            r.side +
            " " +
            r.symbol +
            " · " +
            cash(r.amount);
          return row;
        }),
    );
  }
  async function remote(book, body) {
    const res = await fetch("/api/practice/" + book, {
      method: body ? "POST" : "GET",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      ...(body
        ? {
            body: JSON.stringify(body),
            headers: { "Content-Type": "application/json" },
          }
        : {}),
    });
    if (
      !res.ok ||
      !res.headers.get("content-type")?.includes("application/json")
    )
      throw Error(
        res.status === 409
          ? "Histories differ. Check online before saving."
          : res.status === 400 || res.status === 413
            ? "Invalid or oversized history. Export a local copy."
            : "Sign in to your private workspace or retry.",
      );
    return res.json();
  }
  function restore(rows) {
    ledger(rows);
    const prev = read();
    if (!extendsBook(rows, prev))
      throw Error(
        "Different history here. Export this book first, then reset locally if you want to switch.",
      );
    if (equal(rows, prev)) {
      note("Already current.");
      return;
    }
    if (
      !confirm(
        "Load " +
          (rows.length - prev.length) +
          " additional simulated trades in this browser?",
      )
    )
      return;
    if (!equal(read(), prev)) throw Error("Local trades changed. Retry.");
    localStorage.setItem(storageKey, JSON.stringify(rows));
    window.dispatchEvent(new CustomEvent("practice-restored"));
    show({ book: "fractional", rows }, "Loaded");
  }
  function run(fn) {
    return async () => {
      const token = ++generation;
      try {
        await fn(() => token === generation);
      } catch (e) {
        if (token === generation) note(e.message);
      }
    };
  }
  $("book").onchange = clear;
  $("show").onclick = run(() => {
    clear();
    show(local(), "Local");
  });
  $("export").onclick = run(() => {
    const x = local(),
      a = document.createElement("a");
    a.download = "myfinance-" + x.book + ".json";
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ schema: 1, ...x })], {
        type: "application/json",
      }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $("import").onclick = () => $("file").click();
  $("file").onchange = run(async (valid) => {
    const file = $("file").files[0];
    $("file").value = "";
    if (!file) return;
    if (file.size > 1000000) throw Error("Export file too large.");
    const data = JSON.parse(await file.text());
    if (data.schema !== 1 || data.book !== "fractional")
      throw Error("Select a fractional book export.");
    if (valid() && fractional()) restore(data.rows);
  });
  if (isPrivate) {
    $("get").onclick = run(async (valid) => {
      const { book } = local();
      const data = await remote(book);
      if (!valid()) return;
      show({ book, ...data }, "Online v" + data.version);
      selected = { book, ...data };
      $("pull").hidden = !fractional() || !data.rows.length;
      $("delete").hidden = !data.rows.length;
    });
    $("push").onclick = run(async (valid) => {
      const x = local();
      if (!x.rows.length)
        throw Error("Nothing to save. Check online to load an existing book.");
      if (x.rows.length > 3000)
        throw Error("Online limit is 3,000 entries. Export a copy instead.");
      const other = await remote(x.book);
      if (!valid()) return;
      const diff = relation(x.rows, other.rows);
      if (diff === "same") {
        note("Already saved · v" + other.version);
        return;
      }
      if (diff !== "ahead")
        throw Error(
          "Online history differs. Check online to review it. No changes saved.",
        );
      if (
        !confirm(
          "Save " +
            x.rows.length +
            " " +
            x.book +
            " entries to your signed-in account?",
        )
      )
        return;
      const result = await remote(x.book, {
        rows: x.rows,
        version: other.version,
      });
      if (valid()) {
        clear();
        note("Saved " + x.rows.length + " entries · v" + result.version);
      }
    });
    $("pull").onclick = run(() => {
      if (selected?.book === "fractional") restore(selected.rows);
    });
    $("delete").onclick = run(async (valid) => {
      const item = selected;
      if (
        !item ||
        !confirm(
          "Permanently clear the online " +
            item.book +
            " history? Local copies stay on this device.",
        )
      )
        return;
      await remote(item.book, { version: item.version, clear: true, rows: [] });
      if (valid()) {
        clear();
        note("Online copy cleared.");
      }
    });
  }
  return () => {
    clear();
    panel.querySelector("details").open = false;
  };
}
