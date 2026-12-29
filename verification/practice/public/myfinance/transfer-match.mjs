import {
  reviewTransfers,
  example,
  collision,
  maxBytes,
  quoteDelta,
  syntheticFixture,
} from "./transfer-model.mjs";

const money = (amount, currency) =>
  new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency,
    currencyDisplay: "code",
  }).format(amount / 100);
const describe = (r) => r.id + " · " + r.statement + " · " + r.date;
const exampleFiles = example.split("\n");
const samples = [
  [
    exampleFiles.slice(0, 3).join("\n"),
    [exampleFiles[0], ...exampleFiles.slice(3)].join("\n"),
  ],
  [collision],
];
const download = (name, text) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([text], { type: "text/csv;charset=utf-8" }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
};

export function transferView(root) {
  if (!document.getElementById("transferStyle")) {
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.id = "transferStyle";
    style.href = "/myfinance/transfer-match.css?v=1";
    document.head.append(style);
  }
  root.innerHTML = `<section class="tx" aria-labelledby="txHeading">
 <h2 id="txHeading">Match a brokerage transfer</h2>
 <p>Follow the same shares from a CAD purchase to a USD sale. A transfer between accounts moves shares without creating another trade.</p>
 <div class="tx-actions"><button data-tx="0">Month end</button><button data-tx="1">Two possible matches</button>
 <button id="txLoad" aria-controls="txImport" aria-expanded="false">Open local CSVs</button></div>
 <div id="txImport" hidden><h3>Use your own entries</h3>
 <p>Choose one or two UTF-8 files in the template format. Use aliases instead of account numbers. Files stay in this tab. Switching cases clears your selections.</p>
 <button id="txTemplate">Download sample CSV</button>
 <details><summary>How to format the rows</summary>
 <p>Give each entry a unique ID. Repeat the ID only for the same entry. Use the same asset alias and whole units across the four rows. Pair buy and out with one lot alias, then in and sell with a different one. Enter the total paid and received after fees as positive amounts. Use zero on movement rows. Use a unique shared journal reference on out and in, or leave it blank for manual review.</p>
 <p>Use simple aliases of 1–28 letters, digits, dots, dashes or underscores beginning with a letter or digit. Use YYYY-MM-DD dates. No quoted fields, partial lots, raw broker exports or open positions. Up to 4,000 entries and 512 KB per file.</p></details>
 <label>Statement files<input id="txFiles" type="file" multiple accept=".csv,text/csv"></label></div>
 <p id="txMsg" role="alert"></p><div id="txResults"></div></section>`;
  const $ = (s) => root.querySelector(s);
  const results = $("#txResults"),
    files = $("#txFiles"),
    msg = $("#txMsg");
  let epoch = 0,
    statements = [],
    decisions = new Map(),
    sample = 0,
    rate = "";
  function reset(which) {
    epoch++;
    statements = [];
    decisions.clear();
    sample = which;
    rate = which < 0 ? "" : "0.7200";
    files.value = "";
    $("#txImport").hidden = which >= 0;
    $("#txLoad").setAttribute("aria-expanded", String(which < 0));
    for (const button of root.querySelectorAll("[data-tx]")) {
      button.setAttribute(
        "aria-pressed",
        String(Number(button.dataset.tx) === which),
      );
    }
    results.replaceChildren();
    msg.textContent = "";
  }
  root.querySelectorAll("[data-tx]").forEach(
    (button) =>
      (button.onclick = () => {
        reset(Number(button.dataset.tx));
        statements = samples[sample];
        draw();
      }),
  );
  $("#txLoad").onclick = () => {
    reset(-1);
    files.focus();
  };
  $("#txTemplate").onclick = () =>
    download("transfer-template.csv", example + "\n");
  files.onchange = async () => {
    const chosen = Array.from(files.files);
    reset(-1);
    if (!chosen.length) return;
    const ticket = epoch;
    try {
      if (chosen.length > 2 || chosen.some((f) => f.size > maxBytes))
        throw Error("Choose up to two CSVs, each no larger than 512 KB.");
      msg.textContent = "Reading locally…";
      const data = await Promise.all(chosen.map((f) => f.text()));
      if (ticket !== epoch || !root.contains(results)) return;
      statements = data;
      draw();
    } catch {
      if (ticket === epoch)
        msg.textContent =
          "Could not read these files. Select up to two CSVs, each no larger than 512 KB.";
    }
  };
  function draw(move = false) {
    msg.textContent = "";
    results.replaceChildren();
    let review;
    try {
      review = reviewTransfers(statements, decisions);
    } catch (e) {
      msg.textContent = e.message;
      return;
    }
    const { pairs, pending, remaining, duplicates, totals, ready } = review;
    // All statement fields are strict ASCII aliases, ISO dates, typed amounts or enums.
    const count = pairs.length + pending.length;
    results.innerHTML = `<div class="tx-summary" role="status" tabindex="-1">
     <p>${sample < 0 ? "Local import" : "Fictional example"} · ${review.entries.length} entries · ${duplicates} repeats skipped</p>
     <h3>${ready ? "All transfers matched" : pending.length ? pending.length + " withdrawal" + (pending.length === 1 ? "" : "s") + " to review" : remaining.length + " unmatched deposit" + (remaining.length === 1 ? "" : "s")}</h3>
     <p>${ready ? money(totals.cad, "CAD") + " paid · " + money(totals.usd, "USD") + " received" : pairs.length + " of " + count + " withdrawals matched. Resolve all movements to compare a quote."}</p></div>
     <div id="txChoice"></div><div id="txControls" class="tx-actions"></div>
     <div id="txPairs"></div><div id="txCalculation"></div>
     <details id="txInspect"><summary>Preview a synthetic example</summary>
      <p>This file replaces all identifiers, amounts, quantities and dates. The order and relationships remain visible. Check every row before sharing.</p>
      <label>Generated CSV<textarea id="txPreview" rows="6" readonly spellcheck="false"></textarea></label>
      <button id="txExport" disabled>Download synthetic CSV</button></details>`;
    if (move) $(".tx-summary").focus();
    if (!ready) {
      const next = pending.find((g) => review.possible(g).length > 0);
      const choice = $("#txChoice");
      if (next) {
        choice.innerHTML = `<h3>Where did ${next.out.units} units of ${next.out.asset} go?</h3>
         <p>${describe(next.out)} · Bought for ${money(next.buy.cents, "CAD")}. Check your records before confirming.</p>
         <label>Possible deposits<select id="txSelect"><option value="">Choose a deposit</option></select></label>
         <button id="txConfirm" disabled>Confirm match</button>`;
        const list = $("#txSelect");
        for (const dst of review.possible(next)) {
          list.add(
            new Option(
              describe(dst.in) + " · " + money(dst.sell.cents, "USD"),
              dst.in.id,
            ),
          );
        }
        list.onchange = () => {
          $("#txConfirm").disabled = !list.value;
        };
        $("#txConfirm").onclick = () => {
          if (!list.value) return;
          decisions.set(next.out.id, list.value);
          draw(true);
        };
      } else
        choice.innerHTML =
          "<p>No compatible pair remains. Check for a missing statement, different references or an earlier choice.</p>";
      const outstanding = [
        ...pending.map((g) => g.out),
        ...remaining.map((g) => g.in),
      ];
      choice.insertAdjacentHTML(
        "beforeend",
        `<details><summary>Unpaired entries (${outstanding.length})</summary>
       <ul>${outstanding.map((r) => `<li>${r.event} · ${describe(r)} · ${r.units} ${r.asset} · ${r.ref || "No reference"}</li>`).join("")}</ul></details>`,
      );
    }
    if (decisions.size) {
      $("#txControls").innerHTML =
        '<button id="txUndo">Undo last match</button>';
      $("#txUndo").onclick = () => {
        decisions.delete([...decisions.keys()].at(-1));
        draw(true);
      };
    }
    const target = $("#txPairs");
    let cursor = 0;
    function more() {
      const limit = Math.min(cursor + 12, pairs.length);
      while (cursor < limit) {
        const pair = pairs[cursor++];
        const block = document.createElement("details");
        block.className = "tx-trace";
        block.open = pairs.length === 1;
        block.innerHTML = `<summary>${pair.out.id} to ${pair.in.id} · ${pair.out.units} ${pair.out.asset} · ${pair.reason}</summary>
         <ol>${[
           ["Bought", pair.buy],
           ["Moved out", pair.out],
           ["Moved in", pair.in],
           ["Sold", pair.sell],
         ]
           .map(
             ([name, r]) =>
               `<li><span><b>${name}</b> · ${r.lot}<br>${describe(r)}</span><strong>${r.cents ? money(r.cents, r.currency) : r.units + " units · " + r.currency}</strong></li>`,
           )
           .join("")}</ol>`;
        target.append(block);
      }
      if (cursor < pairs.length) {
        const button = document.createElement("button");
        button.textContent = "Show more matches";
        button.onclick = () => {
          button.remove();
          more();
        };
        target.append(button);
      }
    }
    more();
    if (ready) {
      $("#txCalculation").innerHTML = `<h3>Compare a direct exchange</h3>
       <label>USD per CAD after fees${sample < 0 ? "" : " · example rate"}<input id="txRate" type="text" inputmode="decimal" maxlength="10" autocomplete="off"></label>
       <p id="txTotal" role="status"></p><p>This uses a single quote on the total CAD paid. It leaves out settlement time and price risk. It cannot predict another order’s fill.</p>`;
      const input = $("#txRate");
      input.value = rate;
      input.oninput = () => {
        rate = input.value;
        try {
          const { alternate, delta } = quoteDelta(review, rate);
          $("#txTotal").textContent =
            "Direct exchange " +
            money(alternate, "USD") +
            ". " +
            (delta === 0
              ? "Both routes returned the same amount."
              : "The transfer returned " +
                money(Math.abs(delta), "USD") +
                (delta > 0 ? " more." : " less."));
        } catch (e) {
          $("#txTotal").textContent = rate
            ? e.message
            : "Enter a quote to compare the proceeds.";
        }
      };
      input.oninput();
    }
    const file = syntheticFixture(review);
    $("#txPreview").value = file;
    $("#txInspect").ontoggle = () => {
      $("#txExport").disabled = !$("#txInspect").open;
    };
    $("#txExport").onclick = () => download("synthetic-transfer.csv", file);
  }
  reset(0);
  statements = samples[0];
  draw();
}
