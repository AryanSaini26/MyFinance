"use client";
import { useMemo, useState } from "react";
import { balances, purchaseIndex, type Sheet } from "@/lib/statement";
import { decimal } from "@/lib/goal-plan";
import {
  Utensils,
  House,
  ShoppingBasket,
  TvMinimal,
  Wallet,
  Car,
} from "lucide-react";
import { fmt } from "./instruments";
const money = (n: bigint) => fmt(decimal(n < 0n ? -n : n));
const percent = (n: bigint, total: bigint) =>
  total === 0n ? 0 : Math.min(100, (100 * Number(n)) / Number(total));
const date = (s: string) =>
  new Date(s + "T12:00Z").toLocaleDateString("en-CA", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
export function categoryStyle(category: string) {
  if (/food|dining|restaurant|coffee/i.test(category))
    return { Icon: Utensils, tone: "var(--apricot)" };
  if (/hous|rent|mortgage/i.test(category))
    return { Icon: House, tone: "var(--jade)" };
  if (/grocery|groceries|shopping/i.test(category))
    return { Icon: ShoppingBasket, tone: "var(--violet)" };
  if (/auto|car |transport|gas/i.test(category))
    return { Icon: Car, tone: "#c694aa" };
  if (/subscr|stream|entertain/i.test(category))
    return { Icon: TvMinimal, tone: "#7fa9dc" };
  return { Icon: Wallet, tone: "var(--slate)" };
}
export function BudgetMap({
  report,
  roll,
  toggle,
  currency,
}: {
  report: Sheet;
  roll: boolean;
  toggle: (b: boolean) => void;
  currency: string;
}) {
  const [focus, pick] = useState(""),
    [size, show] = useState(5),
    [limit, expand] = useState(8);
  const info = useMemo(() => balances(report.budgets, roll), [report, roll]);
  const { pending, groups } = useMemo(() => purchaseIndex(report), [report]);
  const rows = useMemo(
    () =>
      info.items.slice().sort((a, b) => {
        const weight = (x: typeof a) =>
          x.left === null ? 1 : x.left < 0n ? 0 : 2;
        return (
          weight(a) - weight(b) ||
          Number((a.left ?? -a.amount) - (b.left ?? -b.amount)) ||
          a.category.localeCompare(b.category)
        );
      }),
    [info],
  );
  const chosen = rows.find((x) => x.category === focus) ?? rows[0];
  const charges = groups.get(chosen?.category) ?? [];
  const month = report.months.at(-1)!.month;
  const label = new Date(month + "-01T12:00Z").toLocaleDateString("en-CA", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <section className="bm" aria-label="Monthly category budgets">
      <div className="bm-head">
        <div>
          <small>
            {label} · {currency} · Posted purchases
          </small>
          <h3 className={info.net < 0n ? "negative" : ""} aria-live="polite">
            {info.count
              ? money(info.net) +
                (info.net < 0n ? " over budget" : " remaining")
              : money(info.unassigned) + " without limits"}
          </h3>
          <p>
            {!info.count
              ? "Set limits below to compare spending with your plan."
              : info.over > 0n
                ? money(info.over) +
                  " over across categories, offset by " +
                  money(info.remaining) +
                  " still available elsewhere."
                : "Spending is within each category limit."}{" "}
            {info.count > 0 &&
              info.unassigned > 0n &&
              money(info.unassigned) + " without a limit is excluded."}
          </p>
        </div>
        <dl>
          {(
            [
              ["Monthly limits", info.limits],
              ["Carried forward", info.carry],
              ["Tracked spending", info.spent],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{money(v)}</dd>
            </div>
          ))}
        </dl>
      </div>
      {info.spent > 0n && (
        <div
          className="category-strip"
          aria-label="Tracked spending by category"
        >
          {rows
            .filter((x) => x.cap !== null && x.amount > 0n)
            .sort((a, b) => Number(b.amount - a.amount))
            .map((x) => (
              <button
                key={x.category}
                title={x.category + " · " + money(x.amount)}
                aria-label={"Inspect " + x.category + " · " + money(x.amount)}
                style={{
                  flexGrow: Number(x.amount),
                  background: categoryStyle(x.category).tone,
                }}
                onClick={() => {
                  pick(x.category);
                  show(5);
                  expand(Math.max(limit, rows.indexOf(x) + 1));
                }}
              />
            ))}
        </div>
      )}
      <div className="bm-meta">
        <label>
          <input
            type="checkbox"
            checked={roll}
            onChange={(e) => toggle(e.target.checked)}
          />{" "}
          Roll over unused limits
        </label>
        <span>{money(pending)} in pending debits excluded</span>
      </div>
      {rows.length > 0 && (
        <div className="bm-grid">
          <div>
            <h4>Categories</h4>
            {rows.slice(0, limit).map((row) => {
              const { Icon, tone } = categoryStyle(row.category);
              const over = row.left !== null && row.left < 0n;
              return (
                <button
                  type="button"
                  key={row.category}
                  className="bm-row"
                  aria-pressed={chosen === row}
                  aria-controls="bm-detail"
                  onClick={() => {
                    pick(row.category);
                    show(5);
                  }}
                >
                  <span className="category-name">
                    <i
                      style={{
                        background:
                          "color-mix(in srgb, " + tone + " 19%, var(--mx-bg))",
                      }}
                    >
                      <Icon size={17} />
                    </i>
                    {row.category}
                  </span>
                  <span className={over ? "bm-amber" : ""}>
                    {row.left === null
                      ? "No limit"
                      : money(row.left) + (over ? " over" : " left")}
                  </span>
                  <span className="bm-rail" aria-hidden="true">
                    <i
                      style={{
                        width:
                          percent(
                            row.amount,
                            row.cap === null
                              ? row.amount
                              : row.cap > row.amount
                                ? row.cap
                                : row.amount,
                          ) + "%",
                        background: tone,
                      }}
                    />
                    {over && (
                      <em
                        style={{ left: percent(row.cap!, row.amount) + "%" }}
                      />
                    )}
                  </span>
                  <small>
                    {money(row.amount)} spent
                    {row.cap !== null ? " of " + money(row.cap) : ""}
                  </small>
                </button>
              );
            })}
            {rows.length > limit && (
              <button onClick={() => expand(limit + 12)}>
                More categories
              </button>
            )}
          </div>
          <div id="bm-detail" aria-live="polite">
            <h4>{chosen.category}</h4>
            <strong>{money(chosen.amount)} spent</strong>
            <p>
              {chosen.limit === null
                ? "No monthly limit"
                : fmt(chosen.limit) +
                  " limit + " +
                  money(chosen.extra) +
                  " carried"}
            </p>
            {!charges.length && <p>No posted purchases this month.</p>}
            {charges.slice(0, size).map((t, i) => (
              <div className="bm-tx" key={i}>
                <small>{date(t.date)}</small>
                <span>
                  {t.merchant}
                  {t.split && <small> · split</small>}
                </span>
                <b>{money(t.amount)}</b>
              </div>
            ))}
            {charges.length > size && (
              <button onClick={() => show(size + 10)}>More purchases</button>
            )}
          </div>
        </div>
      )}
      <details>
        <summary>How the balance works</summary>
        <p>
          Limits plus carry, less posted purchases in those categories. Your
          bank balance is separate. Internal transfers, income and pending
          charges stay outside the calculation. Only the assigned part of a
          split purchase counts. A missing month resets carry. Overages stay in
          the month they occurred.
        </p>
      </details>
    </section>
  );
}
