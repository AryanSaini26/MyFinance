"use client";
import { useState } from "react";
import { api } from "@/lib/client-api";
import { Field, fmt, Grid, Metrics } from "./instruments";
type Feed = {
  data:
    null | { code: string; observations: { date: string; value: number }[] }[];
  press: { title: string; url: string; published: string }[];
  asOf: string;
};
export default function Monitor({ offline }: { offline: boolean }) {
  const [v, set] = useState({
    amount: 25000,
    current: 2,
    promo: 4.5,
    days: 120,
    regular: 1.5,
    fee: 5,
    bonus: 0,
    tax: 30,
  });
  const [feed, show] = useState<Feed | null>(null),
    [message, status] = useState(""),
    [loading, busy] = useState(false);
  const refresh = async () => {
    busy(true);
    try {
      show(await api<Feed>("goals/rates"));
      status("");
    } catch {
      status(
        "Feed unavailable. Check the source directly. Any earlier observations remain dated.",
      );
    } finally {
      busy(false);
    }
  };
  const field = (
    key: keyof typeof v,
    label: string,
    max = 100,
    step = 0.01,
  ) => (
    <Field
      label={label}
      value={v[key]}
      set={(n) => set({ ...v, [key]: n })}
      max={max}
      step={step}
    />
  );
  const interest = (days: number) =>
    (v.amount / 36500) *
    (v.promo * Math.min(v.days, days) +
      v.regular * Math.max(0, days - v.days) -
      v.current * days) *
    (1 - v.tax / 100);
  const net = interest(365) - 12 * v.fee + v.bonus;
  return (
    <>
      <h2>Rate watch</h2>
      <p>
        Compare savings offers using your own terms. Verify eligibility, minimum
        balances and any lockups with the institution.
      </p>
      <div className="mx-panel">
        <h3>What is the promotion worth?</h3>
        <div className="mx-fields">
          {field("amount", "Deposit", 1e9)}
          {field("current", "Current rate %")}
          {field("promo", "Promo rate %")}
          {field("days", "Promo days", 365, 1)}
          {field("regular", "Later rate %")}
          {field("fee", "Extra fee / mo", 1000)}
          {field("bonus", "Eligible net bonus", 100000)}
          {field("tax", "Interest tax %")}
        </div>
        <Metrics
          rows={[
            ["After-tax interest difference", fmt(interest(365))],
            ["Additional fees", fmt(v.fee * 12)],
            ["12-month difference", fmt(net)],
          ]}
        />
        <p>
          Simple interest on a fixed balance for 365 days. The entered bonus is
          already net of tax.
        </p>
      </div>
      <div className="mx-panel">
        <div className="mx-row">
          <h3>Bank of Canada</h3>
          {!offline && (
            <button onClick={refresh} disabled={loading}>
              {loading ? "Checking…" : "Check rates & releases"}
            </button>
          )}
        </div>
        <p>
          {offline
            ? "Offline mode. Open the official sources to check updates."
            : "On request · 15-minute cache · Policy rates are distinct from savings offers."}{" "}
          {feed && "Retrieved " + feed.asOf}
        </p>
        {message && <p role="alert">{message}</p>}
        {feed?.data?.map((x) => (
          <div key={x.code}>
            <h3>
              {x.code === "V39079"
                ? "Overnight target (%)"
                : "CAD per US dollar"}
            </h3>
            <Grid
              head={["Observation date", x.code]}
              rows={x.observations.map((y) => [y.date, y.value])}
            />
          </div>
        ))}
        {feed && !feed.data && <p>Rate data unavailable.</p>}
        {feed && !feed.press.length && <p>Release feed unavailable.</p>}
        {feed?.press.map((x) => (
          <p key={x.url}>
            {x.published} ·{" "}
            <a href={x.url} target="_blank" rel="noreferrer">
              {x.title}
            </a>
          </p>
        ))}
        <div className="mx-row">
          <a
            href="https://www.bankofcanada.ca/rates/interest-rates/canadian-interest-rates/"
            target="_blank"
            rel="noreferrer"
          >
            Policy rates ↗
          </a>
          <a
            href="https://www.bankofcanada.ca/press/press-releases/"
            target="_blank"
            rel="noreferrer"
          >
            Press releases ↗
          </a>
        </div>
      </div>
    </>
  );
}
