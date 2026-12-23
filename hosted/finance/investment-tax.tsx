"use client";
import { useState } from "react";
import { pool, dividends, type Entry, type Action } from "@/lib/investment-tax";
import { decimal } from "@/lib/goal-plan";
const cad = (n: bigint) => (n < 0n ? "−" : "") + "$" + decimal(n < 0n ? -n : n);
const entry = (
  action: Action,
  units: string,
  gross: string,
  fee = "0",
  fx = "1",
): Entry => ({ action, units, gross, fee, fx });
const example = [
  entry("Buy", "100", "1000", "5", "1.30"),
  entry("Sell", "40", "600", "3", "1.35"),
];
function input(label: string, value: string, update: (s: string) => void) {
  return (
    <label>
      {label}
      <input
        inputMode="decimal"
        value={value}
        onChange={(e) => update(e.target.value)}
      />
    </label>
  );
}
function compute<T>(fn: () => T) {
  try {
    return { value: fn() };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
export function InvestmentTax() {
  const [rows, write] = useState<Entry[]>(example),
    [pay, set] = useState(["100", "100", "100", "15", "1.35"]);
  const p = compute(() => pool(rows)),
    d = compute(() => dividends(pay[0], pay[1], pay[2], pay[3], pay[4]));
  return (
    <section className="mx-panel br-tax">
      <small>Ontario · 2026 · Non-registered accounts</small>
      <h3>Investment tax worksheet</h3>
      <p>
        Try the sample sale and dividends below, or enter your own totals.
        Values stay in this tab. All results are in CAD.
      </p>
      <details open>
        <summary>Capital gains and pooled cost</summary>
        <p>
          Use one security across all taxable accounts. Begin with opening units
          and their CAD cost as a buy, then enter this year’s events in order.
          Enter the entire trade value before fees. Use CAD per unit of currency
          on each transaction date, or 1 for CAD. Fees use the same currency and
          date.
        </p>
        {rows.map((r, i) => {
          const patch = (o: Partial<Entry>) =>
            write(rows.map((a, j) => (j === i ? { ...a, ...o } : a)));
          const roc = r.action === "Return of capital",
            split = r.action === "Split",
            line = p.value?.details[i];
          return (
            <div className="tax-row" key={i}>
              <div className="mx-fields">
                <label>
                  Event {i + 1}
                  <select
                    value={r.action}
                    onChange={(e) =>
                      patch(entry(e.target.value as Action, "0", "0"))
                    }
                  >
                    {["Buy", "Sell", "Return of capital", "Split"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                {!roc &&
                  input(split ? "New total units" : "Units", r.units, (v) =>
                    patch({ units: v }),
                  )}
                {!split &&
                  input(roc ? "Return in CAD" : "Gross value", r.gross, (v) =>
                    patch({ gross: v }),
                  )}
                {!roc && !split && (
                  <>
                    {input("Fees", r.fee, (v) => patch({ fee: v }))}
                    {input("CAD rate", r.fx, (v) => patch({ fx: v }))}
                  </>
                )}
              </div>
              <div className="mx-row">
                <small>
                  {line
                    ? "Pooled cost " +
                      cad(line.basis) +
                      (r.action === "Sell"
                        ? " · Cost sold " + cad(line.allocated)
                        : "") +
                      (line.gain !== 0n
                        ? " · Gain / loss " + cad(line.gain)
                        : "")
                    : "Check entries"}
                </small>
                <button onClick={() => write(rows.filter((_, j) => i !== j))}>
                  Remove event {i + 1}
                </button>
              </div>
            </div>
          );
        })}
        <div className="tax-actions">
          <button
            disabled={rows.length >= 100}
            onClick={() => write([...rows, entry("Buy", "1", "0")])}
          >
            + Add event
          </button>
          <button onClick={() => write(example)}>Load sample sale</button>
        </div>
        {p.value ? (
          <div aria-live="polite">
            <div className="br-legend">
              {[
                ["Cost remaining", cad(p.value.basis)],
                ["Gains", cad(p.value.gains)],
                ["Losses", cad(p.value.losses)],
                [
                  "50% inclusion",
                  p.value.included === null ? "Review" : cad(p.value.included),
                ],
              ].map(([l, v]) => (
                <span key={l}>
                  <small>{l}</small>
                  <b>{v}</b>
                </span>
              ))}
            </div>
            {p.value.losses > 0n && (
              <p className="br-low">
                Review superficial losses before netting. Check purchases or
                rights to buy by you or an affiliated person within 30 days
                before or after each loss sale, and ownership at the end of that
                period.
              </p>
            )}
          </div>
        ) : (
          <p role="alert">{p.error}</p>
        )}
        <p>
          Inclusion is the portion of a gain entering income. Final tax depends
          on other gains, losses and income. Use positive return-of-capital
          amounts only. Excess over cost creates a gain. Record reinvested
          purchases separately. Excludes business income and special cases.
        </p>
      </details>
      <details>
        <summary>Canadian and foreign dividends</summary>
        <p>
          Enter actual cash dividends before withholding. Use T5 boxes 24 and
          10, not the grossed-up figures. Use one foreign payment rate per
          calculation.
        </p>
        <div className="mx-fields">
          {[
            "Eligible CAD",
            "Other Canadian CAD",
            "Foreign gross",
            "Foreign tax",
            "CAD rate",
          ].map((l, i) => (
            <div key={l}>
              {input(l, pay[i], (v) =>
                set(pay.map((a, j) => (j === i ? v : a))),
              )}
            </div>
          ))}
        </div>
        {d.value ? (
          <div aria-live="polite" className="mx-fields">
            {[
              ["Taxable Canadian", d.value.taxable],
              ["Federal credit", d.value.federal],
              ["Ontario credit", d.value.ontario],
              ["Foreign gross CAD", d.value.gross],
              ["Withheld CAD", d.value.tax],
              ["Foreign net CAD", d.value.net],
            ].map(([k, v]) => (
              <div key={String(k)}>
                <small>{k}</small>
                <br />
                <b>{cad(v as bigint)}</b>
              </div>
            ))}
          </div>
        ) : (
          <p role="alert">{d.error}</p>
        )}
        <p>
          Eligible and other Canadian dividends use 38% and 15% gross-ups.
          Credits are potential reductions only. Review any foreign tax credit
          separately. Check your slips for the treatment of fund distributions.
        </p>
      </details>
      <small>
        Planning estimates only. Check filing rules and special situations
        separately.
      </small>
      <p className="tax-actions">
        {[
          [
            "CRA capital gains",
            "https://www.canada.ca/en/revenue-agency/services/forms-publications/publications/t4037/capital-gains.html",
          ],
          [
            "T5 guide",
            "https://www.canada.ca/en/revenue-agency/services/forms-publications/publications/t4015/t5-guide-return-investment-income.html",
          ],
          ["Ontario", "https://budget.ontario.ca/2026/annex.html"],
          [
            "Bank of Canada FX",
            "https://www.bankofcanada.ca/rates/exchange/daily-exchange-rates/",
          ],
        ].map(([name, url]) => (
          <a key={name} href={url} target="_blank" rel="noreferrer">
            {name} ↗
          </a>
        ))}
      </p>
    </section>
  );
}
