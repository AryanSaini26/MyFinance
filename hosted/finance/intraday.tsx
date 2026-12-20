"use client";
import { useState } from "react";
const listed = new Set([
  "AAPL",
  "NVDA",
  "MSFT",
  "TSLA",
  "AMD",
  "AMZN",
  "META",
  "GOOG",
  "GOOGL",
  "NFLX",
  "QQQ",
]);
export default function Intraday({ ticker }: { ticker: string }) {
  const [expanded, toggle] = useState(false);
  if (!/^[A-Z]{1,5}$/.test(ticker)) return null;
  const symbol =
    (listed.has(ticker) ? "NASDAQ:" : ticker === "SPY" ? "AMEX:" : "") + ticker;
  const link =
    "https://www.tradingview.com/chart/?symbol=" + encodeURIComponent(symbol);
  const config = {
    autosize: true,
    symbol,
    interval: "15",
    timezone: "America/Toronto",
    theme: "dark",
    style: "1",
    locale: "en",
    allow_symbol_change: false,
    hide_side_toolbar: true,
    calendar: false,
    save_image: false,
    support_host: "https://www.tradingview.com",
  };
  const src =
    "https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#" +
    encodeURIComponent(
      JSON.stringify({
        ...config,
        width: "100%",
        height: "100%",
        utm_medium: "widget_new",
        utm_campaign: "advanced-chart",
      }),
    );
  return (
    <div className="tv">
      <div className="mx-row">
        <button aria-expanded={expanded} onClick={() => toggle(!expanded)}>
          {expanded ? "Hide intraday chart" : "Intraday chart"}
        </button>
        <small>TradingView · sends ticker on open</small>
        <a rel="noopener noreferrer" target="_blank" href={link}>
          Open {ticker} on TradingView ↗
        </a>
      </div>
      {expanded && (
        <>
          <p>
            Check the venue and delay on the chart. Indicative prices can differ
            from the primary exchange. This chart is independent of historical
            replays and option quotes.
          </p>
          <iframe
            title={ticker + " intraday chart by TradingView"}
            sandbox="allow-same-origin allow-scripts allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            src={src}
            style={{ width: "100%", height: 490, border: 0 }}
          />
          <a href={link} target="_blank" rel="noopener noreferrer nofollow">
            {ticker} chart by TradingView
          </a>
        </>
      )}
    </div>
  );
}
